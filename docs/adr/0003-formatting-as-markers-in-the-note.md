# Note formatting is stored as chat-style markers inside the Note

A Note can be bold, italic or struck through. The formatting travels as chat-style markers in the Note's own text: `*bold*`, `_italic_` and `~strikethrough~`, with a backslash escaping a literal marker (`\*`). It does not use HTML or a separate formatting encoding. The sender never sees the markers: the Home page edits the Note formatted in place and saves it as marker text, and the Note page renders the markers back into formatting. So the Locked Note format (ADR 0001) is unchanged and needs no new version. Markers and escapes are also only a few bytes, which matters for short Secret links.

A pair of markers formats text only under chat-app rules:
- The opening marker starts a word, and the closing marker ends one.
- There is no space just inside either marker.
- Both are on the same line.

So `2 * 3 * 4` and `snake_case_name` stay literal. Formats can combine (`*_both_*`). The 60-character limit counts the characters the receiver sees, so markers, escapes and formatting don't count.

Markers can't express every formatting, so the editor normalises what the sender applies to what markers can carry, and shows that result:
- A format loses spaces at its edges.
- A format that starts or ends inside a word is separated with an outer format's markers where one is open. Otherwise it is widened to the whole word: bolding "ell" in "hello" bolds "hello".

Typing a pair converts it as reading would, and text typed straight after a converted pair is not in its format, as in chat apps.

## Considered options

- **HTML or rich-text encoding in the Locked Note:** longer Secret links, a new Locked Note version, and rendering untrusted HTML on the Note page.
- **Markers plus a Locked Note version bump**, so that older Notes never render as formatted: rejected as not worth a format change for casual Notes.

## Consequences

Every Secret link depends on these marker rules. Changing them changes how existing Notes look. A Secret link made before formatting existed will render formatted if its Note happens to contain a marker pair. The Note page always renders through the same formatter, including a wrong Passcode's gibberish, so the display never hints whether a guess was right (ADR 0001). The text is inserted as text nodes, never as HTML.
