class VaultError(Exception):
    """An error shown to the user as `Error: <message>`, exit code 1."""

    @property
    def message(self) -> str:
        return str(self)
