from django.urls import path

from . import api

urlpatterns = [
    path("clients", api.Clients.as_view()),
    path("clients/import", api.ClientImportUpload.as_view()),
    path("clients/import/<int:pk>", api.ClientImportOne.as_view()),
    path("clients/import/<int:pk>/confirm", api.ClientImportConfirm.as_view()),
    path("clients/import/<int:pk>/cancel", api.ClientImportCancel.as_view()),
    path("clients/template.csv", api.ClientTemplate.as_view()),
    path("clients/export.csv", api.ClientExport.as_view()),
    path("categories", api.Categories.as_view()),
    path("categories/<slug:key>", api.CategoryOne.as_view()),
    path("categories/<slug:key>/screen", api.CategoryScreen.as_view()),
    path("categories/<slug:key>/active", api.CategoryActive.as_view()),
    path("committees", api.Committees.as_view()),
    path("committees/<int:pk>", api.CommitteeOne.as_view()),
    path("committees/<int:pk>/members", api.CommitteeMembers.as_view()),
    path("committees/<int:pk>/members/<str:username>/remove", api.CommitteeMemberRemove.as_view()),
    path("committees/<int:pk>/members/<str:username>/nda", api.CommitteeMemberNda.as_view()),
    path("teams", api.Teams.as_view()),
    path("teams/<int:pk>", api.TeamOne.as_view()),
    path("options", api.Options.as_view()),
    path("options/<slug:key>/values", api.OptionValues.as_view()),
    path("options/values/<int:pk>", api.OptionValueOne.as_view()),
]
