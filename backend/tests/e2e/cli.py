"""The operator's commands on the end-to-end database: python -m tests.e2e.cli list-applications"""

from tests.e2e.environment import configure

if __name__ == "__main__":
    configure()
    from app.cli import main

    raise SystemExit(main())
