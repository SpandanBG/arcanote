// Colour maths for the page, as source to put inside an evaluated expression. It defines:
// parse(cssColour), over(top, bottom) to blend a see-through colour onto another, ratio(x, y) for the WCAG
// contrast ratio, and behind(element) for every colour an element can be drawn over: each ancestor's
// background and gradient colours blended in turn, from the page down to the element itself
export const contrastHelpers = `
  const parse = (colour) => {
    const [r, g, b, a = 1] = colour.match(/[\\d.]+/g).map(Number)
    return { r, g, b, a }
  }
  const over = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  })
  const luminance = ({ r, g, b }) => {
    const linear = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
  }
  const ratio = (x, y) => {
    const [light, dark] = [luminance(x), luminance(y)].sort((p, q) => q - p)
    return (light + 0.05) / (dark + 0.05)
  }
  // The colours an element paints over what's behind it: its background colour, then each gradient colour
  const backdrops = (element, behind) => {
    const style = getComputedStyle(element)
    const base = behind.map((colour) => over(parse(style.backgroundColor), colour))
    const stops = style.backgroundImage.match(/rgba?\\([^)]*\\)/g)?.map(parse) ?? []
    return stops.length ? base.flatMap((colour) => stops.map((stop) => over(stop, colour))) : base
  }
  const behind = (element) => {
    const chain = []
    for (let e = element; e; e = e.parentElement) chain.unshift(e)
    return chain.reduce((colours, e) => backdrops(e, colours), [{ r: 255, g: 255, b: 255, a: 1 }])
  }
`
