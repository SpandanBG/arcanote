// A run of formatted text, as the Note format and page.formatting() describe it
export const run = (text, ...formats) => ({
  text,
  bold: formats.includes('bold'),
  italic: formats.includes('italic'),
  strike: formats.includes('strike'),
})
