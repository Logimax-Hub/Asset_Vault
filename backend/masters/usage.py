"""Whether a master record is used by assets, which decides "remove" versus "switch off".

Assets arrive in the next slice. Until then nothing is in use, so fields can still be removed while
the templates are being set up. The assets slice replaces these two functions with real checks;
the rule that in-use fields can only be switched off (Design section 13) is already enforced by
every caller.
"""


def field_in_use(field) -> bool:
    return False


def category_in_use(category) -> bool:
    return False


def client_asset_count(client) -> int:
    return 0
