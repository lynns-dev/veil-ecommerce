export const shopChat = {
  brand: 'Veil', id: 'veil', color: '#433d36',
  welcome: 'Hi! I’m the Veil shopping assistant. Want to see how fragrance powder works or find a scent?',
  checkoutHello: 'Hi! I’m the Veil shopping assistant. Have a quick scent or shipping question?',
  starters: ['How do I use it?', 'What does Original smell like?', 'Shipping'],
  recommendations: [['Original','original'],['Citron Lumineaux','citron'],['The Scent Trio','scent-trio']],
  rules: [
    [/use|apply|puff|spray|what is|how does/, 'Veil is a fine, scented body powder you pat onto your skin with a puff instead of spraying. It wears as a close-to-skin fragrance.'],
    [/citron|citrus|neroli|bergamot/, 'Citron Lumineaux is the citrus option: bergamot and neroli over cedar and white woods.'],
    [/original|vanilla|jasmine|hinoki/, 'Original is soft jasmine, warm hinoki wood, and creamy vanilla. It’s a good starting point if you like a quiet, woody floral.'],
    [/trio|pick|recommend|scent|gift/, 'Original is jasmine, hinoki and vanilla. Citron Lumineaux is a brighter citrus. The Scent Trio lets you explore all three signature scents.'],
  ],
};
export function answerFor(text) {
  if (/human|real person|talk to (a|the) person|talk to (the )?(team|someone)|tracking|charged|payment failed|wrong item|cancel|lost|missing|refund|my order|damaged|allerg|pregnan|medical|rash|unsafe|broke out/i.test(text)) return null;
  if (/discount|coupon|promo|free gift|free sample|freebie|% off/i.test(text)) {
    return { text: 'I can’t add an offer from chat. Any offer that applies will show in your cart or at checkout.', links: [] };
  }
  if (/shipping|delivery|arrive|deliver|how long|returns|exchange/i.test(text)) {
    return /returns|exchange/i.test(text)
      ? { text: 'The return policy explains what’s eligible and how to start a return.', links: [{ label: 'Return policy', href: '/returns' }] }
      : { text: 'Checkout shows the shipping options for your destination. For processing and delivery details, here’s the shipping page.', links: [{ label: 'Shipping details', href: '/shipping' }] };
  }
  const rule = shopChat.rules.find(([pattern]) => pattern.test(text.toLowerCase()));
  if (!rule) return null;
  return { text: rule[1], links: shopChat.recommendations.map(([label, slug]) => ({ label, href: '/product/' + slug })) };
}
