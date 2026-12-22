/** The commands `onMessage` answers; `write` = it changes something */
export const COMMANDS: { command: string; write: boolean; standard?: string }[] = [
    { command: 'help', write: false },
    { command: 'listShares', write: false },
    { command: 'createShare', write: true },
    { command: 'updateShare', write: true },
    { command: 'rotateSecret', write: true },
    { command: 'deleteShare', write: true },
    { command: 'getStateUsages', write: false },
    { command: 'getLog', write: false },
];

export const HELP = `ioBroker.lena: gives guests limited access to chosen states through a link, without an account. A share is a
list of states with rules (read or write, value range, action PIN), an expiry and a link. An agent can list, create,
change, switch off and delete shares.

Commands (sendTo lena.0):
- listShares {}: answer {shares: [{id, name, createdAt, expiresAt, revoked, status: 'active' | 'expired' | 'revoked',
  codes: [{id, name}], items: [{id, mode, min?, max?, pin}]}], problems: string[]}; times are ms since epoch
- createShare {name, expiresAt, items, codes?}: name is a text of 1 to 100 characters; expiresAt is a time in the
  future in ms since epoch; items = [{id, mode: 'read' | 'write', min?, max?, pin?}] with the ID of a state, min and max
  only for numbers, pin = an action PIN of 4 to 64 characters; codes = [{name, code}] login codes the guest has to enter
  (4 to 64 characters); answer {ok: true, share, token}. The token is the secret of the link and is returned only this
  once: the link is <web address>/lena/#<token>
- updateShare {id, name?, expiresAt?, revoked?, items?, codes?}: changes the given fields only; items and codes are
  the complete new lists. An item without pin keeps its PIN, pin: null removes it. A code with its id keeps its hash,
  a code without id is new; answer {ok: true, share}
- rotateSecret {id}: gives the share a new link and ends the old one at once; answer {ok: true, share, token}
- deleteShare {id}: deletes a share for good; answer {ok: true}
- getLog {id?}: what guests did in the last 30 days, of one share or of all, newest first; answer {entries: [{ts, event:
  'set' | 'refused' | 'wrong-code' | 'wrong-pin' | 'blocked' | 'bad-link', ip, shareId?, share?, code?, stateId?, name?,
  from?, value?, reason?, count?}]}; ip is cut down to the network, code is the name of the login code; quick changes of
  a state are one entry from "from" to value; 'bad-link' entries count wrong links and belong to no share
- getStateUsages {ids?, lang?}: where states are used by shares, for the admin
- help {}: this text; answer {help, commands}
Every command can answer {error: string}.

A state that must never be shared (set in its LENA settings) or that needs a PIN cannot be added without one.

How to talk to the user:
- Ask which states, who may change them (read or write), how long the link is valid and whether a PIN is needed
  before you create a share. Use names, not IDs, when you talk to the user, and local times.
- Only create, change, switch off or delete shares on the user's request. Deleting cannot be undone.
- The token is shown once: give the complete link to the user at once and do not log it or keep it.
- A lock or anything dangerous should get a PIN and a short expiry.`;
