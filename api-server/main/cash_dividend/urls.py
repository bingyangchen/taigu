from django.urls import re_path

from main.cash_dividend import views

urlpatterns = [
    re_path(r"^$", views.create_or_list),
    re_path(r"^(?P<cash_dividend_record_id>\w+)[/]?$", views.update_or_delete),
]
