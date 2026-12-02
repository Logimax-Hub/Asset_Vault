from django.urls import path

from . import api

urlpatterns = [
    path("csrf", api.Csrf.as_view()),
    path("invite/check", api.InviteCheck.as_view()),
    path("invite/start", api.InviteStart.as_view()),
    path("invite/complete", api.InviteComplete.as_view()),
    path("prelogin", api.Prelogin.as_view()),
    path("login", api.Login.as_view()),
    path("code", api.Code.as_view()),
    path("me", api.Me.as_view()),
    path("logout", api.Logout.as_view()),
    path("password", api.ChangePassword.as_view()),
]
