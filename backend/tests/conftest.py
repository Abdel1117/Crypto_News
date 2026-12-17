import os

# The tests raise errors on purpose: none may reach the real Sentry project,
# even where SENTRY_DSN is set (inside the dev container, say). Set before any
# test imports the app, which reads the settings once.
os.environ["SENTRY_DSN"] = ""
