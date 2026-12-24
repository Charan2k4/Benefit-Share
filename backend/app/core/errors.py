"""Application error types.

Services raise these; a single exception handler in main.py turns them into a
consistent JSON shape: {"error": {"code": "...", "message": "..."}}.
Messages are written for end users and never include internal details.
"""


class AppError(Exception):
    status_code = 400
    code = "bad_request"
    message = "The request could not be processed."

    def __init__(self, message: str | None = None, *, code: str | None = None) -> None:
        super().__init__(message or self.message)
        self.message = message or self.message
        if code:
            self.code = code


class AuthenticationError(AppError):
    status_code = 401
    code = "not_authenticated"
    message = "Please log in to continue."


class PermissionDeniedError(AppError):
    status_code = 403
    code = "forbidden"
    message = "You do not have permission to do this."


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"
    message = "We could not find what you were looking for."


class ConflictError(AppError):
    status_code = 409
    code = "conflict"
    message = "This action conflicts with existing data."


class RateLimitedError(AppError):
    status_code = 429
    code = "rate_limited"
    message = "Too many tries. Please wait a few minutes and try again."


class ServiceUnavailableError(AppError):
    status_code = 503
    code = "service_unavailable"
    message = "The service is temporarily unavailable."


class ValidationFailedError(AppError):
    status_code = 422
    code = "validation_error"
    message = "Some of the information entered is not valid."
