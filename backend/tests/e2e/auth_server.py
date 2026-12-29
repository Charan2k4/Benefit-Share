"""A stand-in for the parts of Supabase Auth that BenefitShare uses.

TEST ONLY. It answers like Supabase Auth: the same addresses, error codes and
signed ES256 tokens, and it writes confirmed emails and numbers to auth.users.
Instead of sending anything, every SMS code is 123456, and emails wait in
/test/inbox. Passwords live in memory and are gone when it stops.
"""

import base64
import hashlib
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, Response
from jwt.algorithms import ECAlgorithm
from sqlalchemy import Engine, text

from tests.e2e.environment import AUTH_URL

SMS_CODE = "123456"
KEY = ec.generate_private_key(ec.SECP256R1())


class AuthError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        self.status, self.code, self.message = status, code, message


@dataclass
class Login:
    """What is not stored in auth.users."""

    password: str | None = None
    metadata: dict = field(default_factory=dict)
    new_phone: str | None = None
    new_email: str | None = None


@dataclass
class Link:
    """A link in an email, or the code it is exchanged for (PKCE)."""

    user_id: str
    kind: str
    challenge: str | None
    redirect_to: str = ""


def create_auth_app(engine: Engine) -> FastAPI:
    app = FastAPI(openapi_url=None)
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    logins: dict[str, Login] = {}
    sessions: dict[str, str] = {}  # refresh token -> user id
    links: dict[str, Link] = {}
    inbox: dict[str, list[dict]] = {}

    # ----------------------------------------------------------------- helpers
    def find(column: str, value: str):
        with engine.connect() as db:
            # `column` is one of three names written in this file, never user input.
            return db.execute(text(f"select * from auth.users where {column} = :value"), {"value": value}).first()

    def save(user_id: str, **values) -> None:
        with engine.begin() as db:
            db.execute(text("insert into auth.users (id) values (:id) on conflict (id) do nothing"), {"id": user_id})
            for column, value in values.items():
                db.execute(
                    text(f"update auth.users set {column} = :value where id = :id"), {"value": value, "id": user_id}
                )

    def login_of(user_id: str) -> Login:
        return logins.setdefault(str(user_id), Login())

    def user_json(user_id: str) -> dict:
        row, login = find("id", user_id), login_of(user_id)
        now = datetime.now(UTC).isoformat()
        return {
            "id": str(row.id),
            "aud": "authenticated",
            "role": "authenticated",
            "email": row.email or "",
            "email_confirmed_at": row.email_confirmed_at.isoformat() if row.email_confirmed_at else None,
            "phone": row.phone or "",
            "phone_confirmed_at": row.phone_confirmed_at.isoformat() if row.phone_confirmed_at else None,
            "app_metadata": {"provider": "email" if row.email else "phone"},
            "user_metadata": login.metadata,
            "identities": [],
            "is_anonymous": False,
            "created_at": now,
            "updated_at": now,
        }

    def session_json(user_id: str) -> dict:
        user, now = user_json(user_id), datetime.now(UTC)
        lifetime = timedelta(hours=1)
        claims = {
            "sub": user["id"],
            "aud": "authenticated",
            "role": "authenticated",
            "iss": f"{AUTH_URL}/auth/v1",
            "iat": int(now.timestamp()),
            "exp": int((now + lifetime).timestamp()),
            "email": user["email"],
            "phone": user["phone"],
            "session_id": str(uuid.uuid4()),
            "user_metadata": user["user_metadata"],
            "is_anonymous": False,
        }
        refresh = secrets.token_urlsafe(16)
        sessions[refresh] = user["id"]
        return {
            "access_token": jwt.encode(claims, KEY, algorithm="ES256", headers={"kid": "e2e"}),
            "token_type": "bearer",
            "expires_in": int(lifetime.total_seconds()),
            "expires_at": claims["exp"],
            "refresh_token": refresh,
            "user": user,
        }

    def signed_in(request: Request) -> str:
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        try:
            return jwt.decode(token, KEY.public_key(), algorithms=["ES256"], audience="authenticated")["sub"]
        except jwt.PyJWTError as exc:
            raise AuthError(403, "bad_jwt", "invalid JWT") from exc

    def send_email(address: str, user_id: str, kind: str, body: dict, redirect_to: str) -> None:
        token = secrets.token_urlsafe(16)
        links[token] = Link(user_id, kind, body.get("code_challenge"), redirect_to)
        query = urlencode({"token": token, "type": kind, "redirect_to": redirect_to})
        inbox.setdefault(address, []).append({"kind": kind, "link": f"{AUTH_URL}/auth/v1/verify?{query}"})

    @app.exception_handler(AuthError)
    async def _auth_error(_: Request, exc: AuthError) -> JSONResponse:
        return JSONResponse({"code": exc.status, "error_code": exc.code, "msg": exc.message}, status_code=exc.status)

    # ----------------------------------------------------------------- sending
    @app.post("/auth/v1/otp")
    async def otp(request: Request, redirect_to: str = "") -> dict:
        body = await request.json()
        if body.get("phone"):
            phone = body["phone"].lstrip("+")
            if find("phone", phone) is None:
                save(str(uuid.uuid4()), phone=phone)
            return {"message_id": "test"}
        user = find("email", body["email"].lower())
        if user is None:
            raise AuthError(422, "otp_disabled", "Signups not allowed for otp")
        send_email(user.email, str(user.id), "magiclink", body, redirect_to)
        return {}

    @app.post("/auth/v1/signup")
    async def signup(request: Request, redirect_to: str = "") -> dict:
        body = await request.json()
        email = body["email"].lower()
        if find("email", email) is None:  # an existing address gets the same answer, and no email
            user_id = str(uuid.uuid4())
            save(user_id, email=email)
            logins[user_id] = Login(password=body["password"], metadata=body.get("data") or {})
            send_email(email, user_id, "signup", body, redirect_to)
        return user_json(str(find("email", email).id))

    @app.post("/auth/v1/resend")
    async def resend(request: Request, redirect_to: str = "") -> dict:
        body = await request.json()
        user = find("email", body["email"].lower())
        if user and not user.email_confirmed_at:
            send_email(user.email, str(user.id), "signup", body, redirect_to)
        return {}

    @app.post("/auth/v1/recover")
    async def recover(request: Request, redirect_to: str = "") -> dict:
        body = await request.json()
        user = find("email", body["email"].lower())
        if user:
            send_email(user.email, str(user.id), "recovery", body, redirect_to)
        return {}

    # ----------------------------------------------------------------- confirming
    @app.post("/auth/v1/verify")
    async def verify_code(request: Request) -> dict:
        body = await request.json()
        phone = body["phone"].lstrip("+")
        now = datetime.now(UTC)
        if body["type"] == "phone_change":
            user_id = signed_in(request)
            if body["token"] != SMS_CODE or login_of(user_id).new_phone != phone:
                raise AuthError(403, "otp_expired", "Token has expired or is invalid")
            save(user_id, phone=phone, phone_confirmed_at=now)
        else:
            user = find("phone", phone)
            if user is None or body["token"] != SMS_CODE:
                raise AuthError(403, "otp_expired", "Token has expired or is invalid")
            user_id = str(user.id)
            save(user_id, phone_confirmed_at=now)
        return session_json(user_id)

    @app.get("/auth/v1/verify")
    async def verify_link(token: str, redirect_to: str = "") -> RedirectResponse:
        link = links.pop(token, None)
        if link is None:
            error = {
                "error": "access_denied",
                "error_code": "otp_expired",
                "error_description": "Email link is invalid",
            }
            return RedirectResponse(f"{redirect_to}?{urlencode(error)}#{urlencode(error)}", status_code=303)
        now, login = datetime.now(UTC), login_of(link.user_id)
        if link.kind == "email_change":
            save(link.user_id, email=login.new_email, email_confirmed_at=now)
        else:
            save(link.user_id, email_confirmed_at=now)
        code = secrets.token_urlsafe(16)
        links[code] = Link(link.user_id, "code", link.challenge)
        return RedirectResponse(f"{link.redirect_to}?{urlencode({'code': code})}", status_code=303)

    @app.post("/auth/v1/token")
    async def token(request: Request, grant_type: str) -> dict:
        body = await request.json()
        if grant_type == "password":
            user = find("email", body["email"].lower())
            if user is None or login_of(user.id).password != body["password"]:
                raise AuthError(400, "invalid_credentials", "Invalid login credentials")
            if not user.email_confirmed_at:
                raise AuthError(400, "email_not_confirmed", "Email not confirmed")
            return session_json(str(user.id))
        if grant_type == "refresh_token":
            user_id = sessions.pop(body["refresh_token"], None)
            if user_id is None:
                raise AuthError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found")
            return session_json(user_id)
        code = links.pop(body["auth_code"], None)
        digest = base64.urlsafe_b64encode(hashlib.sha256(body["code_verifier"].encode()).digest()).rstrip(b"=")
        if code is None or code.kind != "code" or code.challenge != digest.decode():
            raise AuthError(403, "bad_code_verifier", "code challenge does not match previously saved code verifier")
        return session_json(code.user_id)

    # ----------------------------------------------------------------- the signed-in user
    @app.get("/auth/v1/user")
    async def get_user(request: Request) -> dict:
        return user_json(signed_in(request))

    @app.put("/auth/v1/user")
    async def update_user(request: Request, redirect_to: str = "") -> dict:
        user_id, body = signed_in(request), await request.json()
        login = login_of(user_id)
        if body.get("phone"):
            phone = body["phone"].lstrip("+")
            owner = find("phone", phone)
            if owner is not None and str(owner.id) != user_id:
                raise AuthError(422, "phone_exists", "A user with this phone number has already been registered")
            login.new_phone = phone
        if body.get("email"):
            if find("email", body["email"].lower()) is not None:
                raise AuthError(422, "email_exists", "A user with this email address has already been registered")
            login.new_email = body["email"].lower()
            send_email(login.new_email, user_id, "email_change", body, redirect_to)
        if body.get("password"):
            if body["password"] == login.password:
                raise AuthError(422, "same_password", "New password should be different from the old password.")
            login.password = body["password"]
        return user_json(user_id)

    @app.post("/auth/v1/logout")
    async def logout() -> Response:
        return Response(status_code=204)

    @app.get("/auth/v1/.well-known/jwks.json")
    async def jwks() -> dict:
        key = ECAlgorithm.to_jwk(KEY.public_key(), as_dict=True)
        return {"keys": [{**key, "kid": "e2e", "alg": "ES256", "use": "sig"}]}

    @app.post("/test/login")
    async def add_user(request: Request) -> dict:
        """Like "Add user" in the Supabase Dashboard: a confirmed login without an email."""
        body = await request.json()
        user_id = str(uuid.uuid4())
        save(user_id, email=body["email"].lower(), email_confirmed_at=datetime.now(UTC))
        logins[user_id] = Login(password=body["password"])
        return {"id": user_id}

    @app.get("/test/inbox")
    async def read_inbox(email: str) -> list[dict]:
        return inbox.get(email.lower(), [])

    return app
