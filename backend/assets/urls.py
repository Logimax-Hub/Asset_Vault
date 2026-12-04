from django.urls import path

from . import api

urlpatterns = [
    path("", api.Assets.as_view()),
    path("menu", api.AssetMenu.as_view()),
    path("form-options", api.AssetFormOptions.as_view()),
    path("share", api.Share.as_view()),
    path("<int:pk>", api.AssetOne.as_view()),
    path("<int:pk>/archive", api.AssetArchive.as_view()),
    path("logins/<int:pk>/reveal", api.LoginReveal.as_view()),
]
