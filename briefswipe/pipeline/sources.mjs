// Known newsletters. `from` matches the sender address of an exported email.
// `web` finds the public web version of an issue among the email's own links.
export const SOURCES = {
  superhuman: { name: 'Superhuman AI', badge: 'SH', from: /superhuman/i, web: /^https:\/\/www\.superhuman\.ai\/p\/[^/?]+$/ },
  myclaw: { name: 'MyClaw', badge: 'MC', from: /myclaw/i },
  contrary: { name: 'Contrary Research', badge: 'CR', from: /contrary/i, web: /^https:\/\/contraryresearch\.substack\.com\/p\/[^/?]+$/ },
  ferriss: { name: 'Tim Ferriss', badge: 'TF', from: /fourhour|tim\.blog|ferriss/i },
  bloom: { name: 'Sahil Bloom', badge: 'SB', from: /sahil/i, web: /^https:\/\/www\.sahilbloom\.com\/newsletter\/[^/?]+$/ },
  clear: { name: 'James Clear', badge: 'JC', from: /jamesclear/i, web: /^https:\/\/jamesclear\.com\/3-2-1\/[^/?]+$/ },
  puri: { name: 'Shaan Puri', badge: 'SP', from: /shaan/i, web: /^https:\/\/shaan\.beehiiv\.com\/p\/[^/?]+$/ },
  exploding: { name: 'Exploding Topics', badge: 'ET', from: /explodingtopics/i },
};
