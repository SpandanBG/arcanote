// Shows a formatted Note (lines of runs from the Note format) as DOM nodes. Text only ever goes in
// as text nodes inside strong, em and s, never as HTML, so nothing in a Note can run or link.

const TAGS = [['strike', 's'], ['italic', 'em'], ['bold', 'strong']]

export function noteNodes(lines) {
  return lines.flatMap((line, i) => [...(i ? ['\n'] : []), ...line.map(runNode)])
}

function runNode({ text, ...formats }) {
  let node = document.createTextNode(text)
  for (const [format, tag] of TAGS) {
    if (!formats[format]) continue
    const element = document.createElement(tag)
    element.append(node)
    node = element
  }
  return node
}

// The format a tag in a shown Note stands for
export const FORMAT_OF_TAG = Object.fromEntries(TAGS.map(([format, tag]) => [tag.toUpperCase(), format]))
