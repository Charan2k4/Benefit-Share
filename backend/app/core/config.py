"""Application settings, loaded from environment variables (or backend/.env).

Every secret comes from the environment. Nothing sensitive has a default value,
so a missing credential fails loudly instead of silently using a fake one.
"""

from functools import lru_cache

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "BenefitShare API"
    app_version: str = "1.0.0"
    # ENVIRONMENT (APP_ENV is accepted as an alias).
    environment: str = Field(
        default="development",
        pattern="^(development|test|staging|production)$",
        validation_alias=AliasChoices("ENVIRONMENT", "APP_ENV"),
    )
    # Only raises the log level to DEBUG. Never enables anything else.
    debug: bool = False
    # Business dates (salary months, "today") use Indian Standard Time by default.
    # Stored as a fixed offset so no timezone database is needed on any OS.
    business_utc_offset_minutes: int = Field(default=330, ge=-720, le=840)

    # --- Supabase -----------------------------------------------------------------
    # Project URL, e.g. https://abcd1234.supabase.co (used for JWKS + issuer check).
    supabase_url: str = ""
    # Expected "aud" claim of Supabase user access tokens.
    supabase_jwt_audience: str = "authenticated"
    # Only for projects still on the legacy shared HS256 JWT secret. Leave empty for
    # projects using asymmetric JWT signing keys (verified via the public JWKS).
    supabase_jwt_secret: str = ""
    # OPTIONAL and backend only: moves an account to a new phone number
    # (python -m app.cli approve-recovery) and removes the login and the files of a
    # closed account. Nothing else uses it.
    supabase_secret_key: SecretStr = SecretStr("")

    # --- Database -----------------------------------------------------------------
    # SQLAlchemy URL for the Supabase Postgres database, for example:
    # postgresql+psycopg://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
    database_url: str = ""

    # --- HTTP ---------------------------------------------------------------------
    # Comma-separated list of browser origins allowed to call the API.
    cors_origins: str = "http://localhost:5173"
    # Public URL of the frontend, used to build invitation links.
    frontend_url: str = "http://localhost:5173"

    # --- Invitations ----------------------------------------------------------------
    invitation_ttl_hours: int = Field(default=72, ge=1, le=24 * 14)
    # A new Household Code (also inside the QR code and WhatsApp link) works this
    # many days. 0: it works until the household makes a new one.
    household_code_days: int = Field(default=30, ge=0, le=365)

    # --- WhatsApp (Meta WhatsApp Business Platform, Cloud API) ------------------------
    # off:     no WhatsApp messages, the option is hidden in the app.
    # dry-run: for development. Messages are prepared and marked "simulated"; nothing is sent.
    # live:    really sends. Needs the values below and approved message templates.
    whatsapp_mode: str = Field(default="off", pattern="^(off|dry-run|live)$")
    whatsapp_phone_number_id: str = ""
    whatsapp_access_token: SecretStr = SecretStr("")
    # Checks that delivery reports really come from Meta (App Dashboard > App secret).
    whatsapp_app_secret: SecretStr = SecretStr("")
    # A text you choose yourself and also enter in the App Dashboard for the webhook.
    whatsapp_verify_token: SecretStr = SecretStr("")
    whatsapp_api_version: str = Field(default="v27.0", pattern=r"^v\d+\.\d+$")

    # --- SMS (Twilio Programmable Messaging) -------------------------------------------
    # The same three modes as WhatsApp. This is NOT for the login codes: Supabase sends
    # those with the provider set in its own dashboard.
    sms_mode: str = Field(default="off", pattern="^(off|dry-run|live)$")
    twilio_account_sid: str = ""
    twilio_auth_token: SecretStr = SecretStr("")
    # A Messaging Service (MG...) or a number (+...).
    twilio_sender: str = ""

    # --- Demo -------------------------------------------------------------------------
    # true: a separate demo website. Visitors choose a sample account without a password
    # and can look at everything but change nothing. Needs its own Supabase project and
    # refuses to start with ENVIRONMENT=production.
    demo_mode: bool = False

    # --- Reminders ------------------------------------------------------------------
    # true: this process also creates reminders and sends queued messages every minute.
    # false: run `python -m app.cli run-jobs` from a scheduler instead.
    background_jobs: bool = False

    @field_validator("supabase_url", "frontend_url")
    @classmethod
    def _strip_trailing_slash(cls, value: str) -> str:
        return value.strip().rstrip("/")

    @field_validator("database_url")
    @classmethod
    def _use_psycopg3_driver(cls, value: str) -> str:
        """Supabase shows connection strings as postgresql://...; SQLAlchemy would
        then look for psycopg2, which is not installed. Select psycopg 3 instead."""
        value = value.strip()
        for prefix in ("postgres://", "postgresql://"):
            if value.startswith(prefix):
                return "postgresql+psycopg://" + value[len(prefix) :]
        return value

    @model_validator(mode="after")
    def _demo_is_never_production(self) -> "Settings":
        if self.demo_mode and self.environment == "production":
            raise ValueError("DEMO_MODE needs its own project. It cannot run with ENVIRONMENT=production.")
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def supabase_issuer(self) -> str:
        return f"{self.supabase_url}/auth/v1"

    @property
    def supabase_jwks_url(self) -> str:
        return f"{self.supabase_url}/auth/v1/.well-known/jwks.json"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def whatsapp_missing(self) -> list[str]:
        """Names of the settings that live WhatsApp sending still needs."""
        required = {
            "WHATSAPP_PHONE_NUMBER_ID": self.whatsapp_phone_number_id,
            "WHATSAPP_ACCESS_TOKEN": self.whatsapp_access_token.get_secret_value(),
            "WHATSAPP_APP_SECRET": self.whatsapp_app_secret.get_secret_value(),
            "WHATSAPP_VERIFY_TOKEN": self.whatsapp_verify_token.get_secret_value(),
        }
        return [name for name, value in required.items() if not value]

    @property
    def sms_missing(self) -> list[str]:
        """Names of the settings that live SMS sending still needs."""
        required = {
            "TWILIO_ACCOUNT_SID": self.twilio_account_sid,
            "TWILIO_AUTH_TOKEN": self.twilio_auth_token.get_secret_value(),
            "TWILIO_SENDER": self.twilio_sender,
        }
        return [name for name, value in required.items() if not value]


@lru_cache
def get_settings() -> Settings:
    return Settings()
