from django.urls import path

from . import api

urlpatterns = [
    path("", api.SettingsView.as_view()),
    path("networks", api.Networks.as_view()),
    path("networks/<int:pk>/remove", api.NetworkRemove.as_view()),
    path("emergency", api.Emergency.as_view()),
    path("emergency/<int:pk>/end", api.EmergencyEnd.as_view()),
    path("reminders", api.ReminderRules.as_view()),
    path("reminders/<int:pk>", api.ReminderRuleOne.as_view()),
    path("reminders/<int:pk>/remove", api.ReminderRuleRemove.as_view()),
]
