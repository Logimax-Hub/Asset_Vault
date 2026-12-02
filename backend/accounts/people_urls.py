from django.urls import path

from . import people_api as api

urlpatterns = [
    path("", api.People.as_view()),
    path("options", api.PeopleOptions.as_view()),
    path("<str:username>", api.Person.as_view()),
    path("<str:username>/invite", api.PersonInvite.as_view()),
    path("<str:username>/unlock", api.PersonUnlock.as_view()),
    path("<str:username>/deactivate", api.PersonDeactivate.as_view()),
]
