from datetime import date

TWSE_NO_DATA_MESSAGE = "沒有符合條件的資料"

# TWSE blocks clients that send requests too fast. Its realtime API allows 3
# requests in 5 seconds; the commands that fetch past data stay below that.
PAST_DATA_REQUEST_INTERVAL_SECONDS = 2
BUSINESS_REQUEST_INTERVAL_SECONDS = 1.5


def parse_roc_date(roc_date_string: str) -> date:
    return date(
        int(roc_date_string[:3]) + 1911,
        int(roc_date_string[3:5]),
        int(roc_date_string[5:]),
    )
