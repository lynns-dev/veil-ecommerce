import React from 'react';
import ProductVisual from './ProductVisual';
import { getProductById, TASSEL_GIFT } from '../lib/products';
import { T } from '../lib/theme';
import { standardDeliveryWindow } from '../lib/standardDeliveryWindow';

const orderHeading = { fontSize: 18, lineHeight: '24px', fontWeight: 700, fontFamily: 'inherit', margin: 0 };
const totalRow = { display: 'flex', justifyContent: 'space-between', gap: 12, paddingTop: 12, borderTop: '1px solid ' + T.line };

function DeliveryWindow() {
  const [minute, setMinute] = React.useState(null);
  React.useEffect(() => {
    const update = () => setMinute(Math.floor(Date.now() / 60000));
    update();
    const tick = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, []);
  if (minute === null) return null;
  const { start, end, countdown } = standardDeliveryWindow(new Date(minute * 60000));
  return (
    <div style={{ paddingBottom: 12, borderBottom: '1px solid ' + T.line }}>
      <p style={{ color: T.soft, fontSize: 14, lineHeight: '20px', fontWeight: 600, margin: '0 0 4px' }}>Arrival by</p>
      <p style={orderHeading}>{start} – {end}</p>
      <p style={{ color: T.soft, fontSize: 14, lineHeight: '20px', margin: '4px 0 0' }}>
        If you order in the next <strong>{countdown}</strong> (by 3 a.m. your time).
      </p>
    </div>
  );
}

export default function CheckoutOrderRecap({ items, total, checkingDiscount, datedEstimate, deliveryFallback }) {
  return (
    <section aria-label="Order summary" style={{ display: 'grid', gap: 12, padding: 16, marginTop: 16, border: '1px solid ' + T.line, borderRadius: 6, background: '#fafafa', color: T.ink }}>
      {datedEstimate ? <DeliveryWindow /> : deliveryFallback && <p style={{ color: T.soft, fontSize: 14, margin: 0 }}>{deliveryFallback}</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
        {items.map(item => {
          const product = item.id === TASSEL_GIFT.id ? TASSEL_GIFT : getProductById(item.id);
          return (
            <li key={item.id} style={{ display: 'grid', gridTemplateColumns: '40px max-content minmax(0, 1fr)', gap: 8, alignItems: 'center', fontSize: 14, overflowWrap: 'anywhere' }}>
              <div aria-hidden="true" style={{ width: 40, height: 40, border: '1px solid ' + T.line, borderRadius: 4, overflow: 'hidden', boxSizing: 'border-box', backgroundColor: '#fff' }}>
                <ProductVisual id={item.id} images={product?.images || item.images} width={38} hoverSwap={false} />
              </div>
              <span>{item.quantity} ×</span>
              <span>{item.name}{item.size && <span style={{ color: T.soft }}> · {item.size}</span>}</span>
            </li>
          );
        })}
      </ul>
      <div style={{ ...totalRow, ...orderHeading }}>
        <span>{checkingDiscount ? 'Order total updating' : 'Order total'}</span>
        <span style={{ whiteSpace: 'nowrap' }}>{checkingDiscount ? '…' : '$' + total.toFixed(2)}</span>
      </div>
    </section>
  );
}
