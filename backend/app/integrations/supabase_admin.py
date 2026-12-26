"""The Supabase admin calls for moving an account to a new number, closing an account, and demo accounts.

Uses the project's SECRET key, which bypasses every access rule. It is read
from backend/.env, used only by the operator's command line and the regular
jobs, and must never reach the frontend or the repository.
"""

import uuid

import httpx

from app.core.config import Settings
from app.core.errors import ServiceUnavailableError


class SupabaseAdmin:
    def __init__(self, settings: Settings, client: httpx.Client | None = None) -> None:
        key = settings.supabase_secret_key.get_secret_value()
        if not key or not settings.supabase_url:
            raise ServiceUnavailableError(
                "SUPABASE_SECRET_KEY is not set in backend/.env. Create one under Supabase Dashboard > "
                "Project Settings > API Keys > Secret keys. Never put it in the frontend."
            )
        self._client = client or httpx.Client(timeout=15)
        self._base = f"{settings.supabase_url}/auth/v1/admin/users"
        self._storage = f"{settings.supabase_url}/storage/v1/object"
        self._headers = {"apikey": key, "Authorization": f"Bearer {key}"}

    def _call(self, method: str, user_id: uuid.UUID | None, **kwargs) -> httpx.Response:
        address = f"{self._base}/{user_id}" if user_id else self._base
        try:
            return self._client.request(method, address, headers=self._headers, **kwargs)
        except httpx.HTTPError as exc:
            raise ServiceUnavailableError("Supabase could not be reached. Nothing was changed.") from exc

    def create_user(self, *, email: str = "", phone: str = "", password: str = "") -> uuid.UUID:
        """A login that is already confirmed. Only for demo accounts, see app/services/demo.py."""
        if email:
            body = {"email": email, "password": password, "email_confirm": True}
        else:
            body = {"phone": phone.lstrip("+"), "phone_confirm": True}
        response = self._call("POST", None, json=body)
        if response.status_code not in (200, 201):
            raise ServiceUnavailableError(
                f"Supabase refused to create the login {email or phone} (HTTP {response.status_code})."
            )
        return uuid.UUID(response.json()["id"])

    def delete_user(self, user_id: uuid.UUID) -> None:
        response = self._call("DELETE", user_id)
        if response.status_code not in (200, 204, 404):  # 404: already removed by an earlier try
            raise ServiceUnavailableError(f"Supabase refused to remove the empty login (HTTP {response.status_code}).")

    def close_login(self, user_id: uuid.UUID) -> None:
        """The person can never log in again, and Supabase replaces the email and the number by a code.

        The row itself must stay: profiles.id points to it, and a real deletion would take the
        salary records of the other side with it."""
        response = self._call("DELETE", user_id, json={"should_soft_delete": True})
        if response.status_code not in (200, 204, 404):  # 404: already closed by an earlier try
            raise ServiceUnavailableError(f"Supabase refused to close the login (HTTP {response.status_code}).")

    def delete_files(self, bucket: str, paths: list[str]) -> None:
        if not paths:
            return
        try:
            response = self._client.request(
                "DELETE", f"{self._storage}/{bucket}", headers=self._headers, json={"prefixes": paths}
            )
        except httpx.HTTPError as exc:
            raise ServiceUnavailableError("Supabase could not be reached. Nothing was changed.") from exc
        if response.status_code not in (200, 404):  # 404: the bucket does not exist, so neither do the files
            raise ServiceUnavailableError(f"Supabase refused to remove the files (HTTP {response.status_code}).")

    def set_phone(self, user_id: uuid.UUID, phone: str) -> None:
        response = self._call("PUT", user_id, json={"phone": phone.lstrip("+"), "phone_confirm": True})
        if response.status_code != 200:
            raise ServiceUnavailableError(f"Supabase refused the new number (HTTP {response.status_code}).")
