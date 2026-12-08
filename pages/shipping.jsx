import React from 'react';
import PolicyLayout, { PolicySection } from '../components/PolicyLayout';

export default function ShippingPolicy() {
  return (
    <PolicyLayout title="Shipping Policy" path="/shipping" updated="July 2026">
      <p>We currently ship to U.S. addresses, including Puerto Rico.</p>

      <PolicySection title="Processing time">
        <p>
          Orders are typically processed and handed off to the carrier within 1 business day. You'll receive a
          confirmation email as soon as your order ships.
        </p>
      </PolicySection>

      <PolicySection title="Shipping cost">
        <p>Standard Shipping is a flat $3, and free automatically on orders of $45 or more, before any discount codes.</p>
      </PolicySection>

      <PolicySection title="Delivery estimates">
        <p>
          Most orders in the contiguous U.S. arrive within 3–5 business days of being placed. Puerto Rico delivery may take 10 days or longer in transit. These are estimates, not guarantees.
        </p>
      </PolicySection>

      <PolicySection title="Order tracking">
        <p>
          A tracking link is included in your shipping confirmation email so you can follow your package to your
          door.
        </p>
      </PolicySection>

      <PolicySection title="Lost, delayed, or damaged packages">
        <p>
          If your order hasn't arrived within the expected window, or arrives damaged, email us at{' '}
          <a href="mailto:hello@veilpuff.com" style={{ textDecoration: 'underline' }}>hello@veilpuff.com</a> with your
          order number and we'll help sort it out.
        </p>
      </PolicySection>

      <PolicySection title="Incorrect address">
        <p>
          Please double-check your shipping address at checkout — we're not able to reroute a package once it's been
          handed to the carrier, and re-shipping to a corrected address may incur an additional shipping charge.
        </p>
      </PolicySection>
    </PolicyLayout>
  );
}
