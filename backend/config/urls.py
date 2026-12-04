from django.urls import include, path

from vaultsettings.api import AccessStatus

urlpatterns = [
    path("api/v1/auth/access", AccessStatus.as_view()),
    path("api/v1/auth/", include("accounts.urls")),
    path("api/v1/people/", include("accounts.people_urls")),
    path("api/v1/masters/", include("masters.urls")),
    path("api/v1/settings/", include("vaultsettings.urls")),
    path("api/v1/audit/", include("audit.urls")),
    path("api/v1/roles/", include("policy.urls")),
    path("api/v1/assets/", include("assets.urls")),
]
