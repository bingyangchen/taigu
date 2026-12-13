"""Check that the outside services main.market.services parses still answer in
the format it expects. CI does not run these, because they need the network."""

from main.market import Market
from main.market.services import _fetch_business, _fetch_security_list


def test_listed_list_holds_tsmc_and_innovation_board_stocks() -> None:
    listings = _fetch_security_list(Market.TSE)

    assert len(listings) > 1000
    assert {listing.market for listing in listings} == {Market.TSE}
    [tsmc] = [listing for listing in listings if listing.security_id == "2330"]
    assert (tsmc.name, tsmc.category) == ("台積電", "股票")
    assert any(listing.category == "創新板" for listing in listings)


def test_otc_list_holds_many_securities() -> None:
    listings = _fetch_security_list(Market.OTC)

    assert len(listings) > 1000
    assert {listing.market for listing in listings} == {Market.OTC}
    assert any(listing.category == "股票" for listing in listings)


def test_mops_lists_the_business_of_tsmc() -> None:
    assert _fetch_business("2330")
