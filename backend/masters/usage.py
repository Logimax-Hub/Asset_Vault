"""Whether a master record is used by assets, which decides "remove" versus "switch off" (Design section 13).

A field holds data when any asset, row or login of its category has a value for it (or, for a secret field,
encrypted text). Removed logins count too, so their history stays readable.
"""

from .models import SECRET_TYPES


def field_in_use(field) -> bool:
    from assets.models import Asset, AssetRow, Login, LoginSecret

    s = field.section
    if field.type in SECRET_TYPES:
        return LoginSecret.objects.filter(login__asset__category_id=s.category_id, login__section_key=s.key,
                                          field_key=field.key).exists()
    if s.holds_logins:
        return Login.objects.filter(asset__category_id=s.category_id, section_key=s.key,
                                    values__has_key=field.key).exists()
    if s.repeatable:
        return AssetRow.objects.filter(asset__category_id=s.category_id, section_key=s.key,
                                       values__has_key=field.key).exists()
    return Asset.objects.filter(category_id=s.category_id, **{f"values__{s.key}__has_key": field.key}).exists()


def category_in_use(category) -> bool:
    from assets.models import Asset

    return Asset.objects.filter(category=category).exists()


def client_asset_count(client) -> int:
    from assets.models import Asset

    return Asset.objects.filter(client=client, status="active").count()
