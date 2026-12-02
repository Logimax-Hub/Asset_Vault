from django.urls import path

from .api import RecentEvents

urlpatterns = [
    path("events", RecentEvents.as_view()),
]
