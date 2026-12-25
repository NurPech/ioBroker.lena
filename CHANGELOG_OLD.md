# Older changes
## 0.1.0 (2026-12-22)
* (m1kad0) the adapter title is `LENA` in all languages, the descriptions keep "Lightweight Ephemeral Named Access" as the English name of the acronym
* (m1kad0) new setting "Trusted proxies": behind a reverse proxy or tunnel the rate limits count the address of each guest
* (m1kad0) LENA requires `web` 9.3.0 or newer, older versions send guests to the login page
* (m1kad0) the PIN dialog of the guest page no longer opens again after confirming with Enter
* (m1kad0) the web instance is chosen from a list in the settings
* (m1kad0) new tab "Log": what guests switched and which attempts were refused, with censored IP addresses

## 0.0.2 (2026-12-20)
* (m1kad0) guest page: the slider has a visible thumb and a filled track, buttons react to a tap

## 0.0.1 (2026-12-20)
* (m1kad0) initial release
* (m1kad0) admin: manage shares (create, change, switch off, new link, delete), link and QR code shown once, `publicUrl` setting
