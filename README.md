![Logo](admin/lena.png)
# ioBroker.lena

[![NPM version](https://img.shields.io/npm/v/iobroker.lena.svg)](https://www.npmjs.com/package/iobroker.lena)
[![Downloads](https://img.shields.io/npm/dm/iobroker.lena.svg)](https://www.npmjs.com/package/iobroker.lena)
![Number of Installations](https://iobroker.live/badges/lena-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/lena-stable.svg)

[![NPM](https://nodei.co/npm/iobroker.lena.png?downloads=true)](https://nodei.co/npm/iobroker.lena/)

**Tests:** ![Test and Release](https://github.com/NurPech/ioBroker.lena/workflows/Test%20and%20Release/badge.svg)

## LENA adapter for ioBroker

LENA (Lightweight Ephemeral Named Access) lets you give guests access to a few chosen states of your smart home through
a link, without an account. Think of the holiday flat: the guests may switch the lights, set the heating between 18 and
24 °C and open the front door with a PIN, for the length of their stay. After that the link stops working.

LENA is a web extension: it runs inside a `web` instance and adds the guest page below `/lena` of that instance. It
does not open a port of its own.

### What a guest gets

- A small page that works on a phone, with only the states of the share. Every state gets the control that fits it:
  a switch, a slider (when the share sets a lowest and a highest value), a number field or a list of choices.
- Live values: changes in ioBroker show up on the page at once.
- Nothing else. A guest never sees state IDs, other states, other adapters or the admin.

### What you control

- **Shares.** A share is a list of states with rules, an expiry time and a link. Per state you choose *read* or *write*,
  and for numbers a lowest and a highest value.
- **Expiry and revoking.** Every share has an end. You can switch a share off at any time, or give it a new link, and
  the old link stops working at once, also for pages that are open right now.
- **Action PIN.** A state can need a PIN for every change, for example a door lock.
- **Personal login codes.** A share can ask for a code before it shows anything. Every person gets their own code, so
  you can tell them apart and remove one without touching the others.
- **Guardrails at the state.** In the object settings of any state you can mark it as *never share*, *needs a PIN*, or
  limit the values. These limits win over every share, so one wrong click in a share cannot open the alarm panel.

## Installation

Install the adapter through the ioBroker Admin or with `iob add lena`. You need a running `web` adapter.

## Configuration

Open the settings of the LENA instance.

| Setting | Meaning |
| --- | --- |
| Web instance | The `web` instance that serves LENA, chosen from the existing ones, or all of them. |
| Public address | The address your guests use to reach the web instance, e.g. `https://home.example.org`. It is used for links and QR codes. Empty: the address is worked out from the web instance. |
| Trusted proxies | IP addresses or networks of your reverse proxy or tunnel, e.g. `127.0.0.1, ::1, 10.0.0.0/24` (`127.0.0.1` and `::1` for a proxy on the same machine). Only requests from them may name the address of the guest in `X-Forwarded-For`. |

The links must be reachable from outside, so put the web instance behind HTTPS (reverse proxy, VPN or a tunnel). The admin
warns when the link is plain `http`.

**Behind a reverse proxy or a tunnel, fill in "Trusted proxies".** Otherwise all guests have the address of the proxy, and
the failed attempts of one visitor can lock out everybody. The proxy has to send the `X-Forwarded-For` header. Enter only
the addresses of your proxies, not your whole home network: whoever is trusted can name any address.

LENA needs `web` 9.3.0 or newer.

## What a guest sees as the value

A value counts when the device has confirmed it (`ack`). While a command is not confirmed, the guest keeps seeing the value
from before. States below `0_userdata.`, `javascript.` and `alias.` are often written without `ack`, so their values are
always shown, also an unconfirmed command for a device behind an alias.

## Creating a share

1. Open the tab **Shares** in the settings of the LENA instance and create a share.
2. Give it a name and an expiry, pick the states, and set read or write, value limits and PINs.
3. Optionally add personal login codes.
4. Save. The link and a QR code are shown **once**. LENA only stores a hash of the secret, so it cannot show the link
   again. If you lose it, create a new link for the share.

The link looks like `<address of the web instance>/lena/#<token>`. The token is behind the `#`, so browsers do not send it
to the server in the address.

## Guardrails of a state

Open the object list in admin, click the settings (wrench) of a state and select the LENA tab:

- **Never share this state**: guests can never see or change it.
- **Every change needs an action PIN**: a share without a PIN for this state does not show it.
- **Lowest / highest value a guest may set** (numbers): no share can go beyond these values.

## Log

The tab **Log** shows what happened in the last 30 days: what guests switched, refused attempts (wrong code or PIN, a
value that is not allowed), blocks after too many attempts and wrong links. It can be filtered by type, share and login
code; the history button of a share opens it for that share. Codes and PINs are never logged. Quick changes of a state,
like the steps of a slider, are one entry, and wrong links are counted per network and hour. A share keeps at most 1000
entries.

The address of a guest is cut down: in a network of the ioBroker server its mask is used, otherwise the last two octets
(IPv4) or the last five blocks (IPv6) are zero. The log is the file `log.json` in `lena.<n>.log` of the ioBroker file
storage. Deleting a share deletes its log.

## Security

- The secret of a link is stored only as a hash. PINs and login codes are stored only as salted `scrypt` hashes. Nothing
  of this is ever logged.
- An unknown, wrong, revoked and expired link all look the same to the guest.
- The guest page only gets opaque keys, never state IDs. Every write is checked again on the server against the share
  and the guardrails of the state. What the page hides is only a convenience.
- Wrong links, PINs and codes are rate limited. Requests have a size limit, the number of open live connections is
  limited, and the server sends a strict content security policy, `no-store` and `no-referrer`.
- The rate limits and the key of the login sessions are only kept in memory. After a restart of the web instance, the
  limits start at zero and guests of a share with login codes have to enter their code again.
- Shares are kept in the object `lena.<n>.shares`, not in the adapter settings, so saving the settings cannot overwrite
  them.

## Control by messages (for scripts and AI agents)

The shares can be managed with `sendTo("lena.0", command, message)`: `listShares`, `createShare`, `updateShare`,
`rotateSecret`, `deleteShare`, `getLog` and `getStateUsages`. The command `help` describes the details and is meant for AI agents.
The link of a new share is only in the answer of `createShare` and `rotateSecret`.

## Changelog
<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**
* (m1kad0) guest page: a switch without a known value offers "On" and "Off" instead of guessing
* (m1kad0) the README explains which value a guest sees

### 0.1.4 (2026-12-25)
* (m1kad0) corrected wrong translations in the version news

### 0.1.3 (2026-12-25)
* (m1kad0) while a device has not confirmed a command, guests keep seeing the value from before, also after a reload

### 0.1.2 (2026-12-25)
* (m1kad0) the guest page is translated into all ioBroker languages
* (m1kad0) guests see a change of a device only when the device has confirmed it
* (m1kad0) corrected the title of the settings page

### 0.1.1 (2026-12-25)
* (m1kad0) log: new filter "All failed attempts", all types can be chosen at any time

### 0.1.0 (2026-12-22)
* (m1kad0) the adapter title is `LENA` in all languages, the descriptions keep "Lightweight Ephemeral Named Access" as the English name of the acronym
* (m1kad0) new setting "Trusted proxies": behind a reverse proxy or tunnel the rate limits count the address of each guest
* (m1kad0) LENA requires `web` 9.3.0 or newer, older versions send guests to the login page
* (m1kad0) the PIN dialog of the guest page no longer opens again after confirming with Enter
* (m1kad0) the web instance is chosen from a list in the settings
* (m1kad0) new tab "Log": what guests switched and which attempts were refused, with censored IP addresses

Older changelog entries are in [CHANGELOG_OLD.md](CHANGELOG_OLD.md).

## License
MIT License

Copyright (c) 2026 m1kad0 <leonie+iobroker@sgessinger.de>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
