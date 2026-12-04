# Notes are obfuscated with the Passcode, not encrypted

Arcanote is for casual, low-stakes Notes, not sensitive data, so a Note is locked by scrambling it with its Passcode as the key instead of encrypting it. Real encryption would need a salt, an IV and padded ciphertext, which would make the Secret link much longer. The Passcode is never put in the Secret link, so a wrong Passcode shows only gibberish.

## Consequences

Anyone who has the Secret link can recover the Note by brute force or analysis. Don't present Arcanote as secure, and don't "fix" this by switching to encryption without revisiting this decision, because that would change the Secret link format.
