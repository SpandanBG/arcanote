# Notes are obfuscated with the Passcode, not encrypted

Arcanote is for casual, low-stakes Notes, not sensitive data, so a Note is locked by scrambling it with its Passcode as the key instead of encrypting it. Real encryption (AES-GCM with a PBKDF2-derived key) adds about 60 characters of salt, IV and tag to every Secret link, which is a large cost for the short Notes Arcanote is meant for. The Passcode is never put in the Secret link, so a wrong Passcode shows only gibberish.

A Note is locked in this order:

1. **Compress** the UTF-8 bytes of the Note (`deflate-raw`). A flag byte records whether compression was used, so it is skipped when it would make the output bigger.
2. **Obfuscate** with a seeded keystream XOR. The Passcode and a short random salt (8 bytes) are hashed with cyrb128 to seed an sfc32 pseudo-random byte stream, which is XORed with the bytes. The salt is stored in the Secret link so two Notes with the same Passcode don't share a keystream.
3. **URL-encode** a format version byte, the salt, flag and scrambled bytes as base64url and put them in the fragment of the Secret link (`note.html#…`), so the Locked Note needs no percent-encoding and is never sent to a server.

Unlocking reverses the steps.

## Consequences

Anyone who has the Secret link can recover the Note by guessing the Passcode offline, quickly. Don't present Arcanote as secure. Don't "fix" this by switching to encryption without revisiting this decision, because that would change the Secret link format. A new format must take a new version number, and unlocking must keep reading the old ones.
