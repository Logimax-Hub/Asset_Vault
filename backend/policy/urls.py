from django.urls import path

from . import api

urlpatterns = [
    path("", api.Roles.as_view()),
    path("<slug:key>", api.RoleOne.as_view()),
    path("<slug:key>/remove", api.RoleRemove.as_view()),
]
