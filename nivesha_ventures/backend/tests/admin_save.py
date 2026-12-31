"""Saves a venture the way the admin screens do: with the values the admin was looking at."""


def save_as_admin(client, url, json, headers):
    seen = client.get(url, headers=headers).json()
    return client.patch(url, json={**json, "based_on": {**seen}}, headers=headers)
