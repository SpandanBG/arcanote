const r=[["strike","s"],["italic","em"],["bold","strong"]];export function noteNodes(e){return e.flatMap((t,n)=>[...n?[`
`]:[],...t.map(s)])}function s({text:e,...t}){let n=document.createTextNode(e);for(const[c,a]of r){if(!t[c])continue;const o=document.createElement(a);o.append(n),n=o}return n}export const FORMAT_OF_TAG=Object.fromEntries(r.map(([e,t])=>[t.toUpperCase(),e]));
