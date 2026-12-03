import { Order, customerName, itemName } from './types'
import { businessInfo, acceptedPaymentsHtml } from './settings'
import { formatDate } from './orders'

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function money(n: number | null | undefined): string {
  if (n == null) return '$0.00'
  return `$${n.toFixed(2)}`
}

function fmtDate(iso: string | null): string {
  return formatDate(iso) || '—'
}

function fmtTime(hhmm: string | null | undefined): string {
  if (!hhmm) return ''
  const [h, m] = hhmm.split(':').map(Number)
  if (isNaN(h) || isNaN(m)) return hhmm
  const ampm = h < 12 ? 'AM' : 'PM'
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`
}

// Inline-styled HTML receipt (email clients need inline styles).
export function buildReceiptHtml(
  order: Order,
  info: ReturnType<typeof businessInfo>,
  note?: string,
): string {
  const business = esc(info.businessName)
  const rows = order.items
    .filter((i) => i.qty || i.amount || (i.options && i.options.length) || i.description || i.note)
    .map(
      (i) => `
      <tr>
        <td style="padding:6px 0;border-bottom:1px solid #eee;">
          ${esc(itemName(i))}${
            i.options && i.options.length ? ` <span style="color:#888;">(${i.options.join(', ')})</span>` : ''
          }${i.note ? `<br/><span style="color:#888;font-size:12px;">${esc(i.note)}</span>` : ''}
        </td>
        <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:center;color:#555;">${i.qty ?? ''}</td>
        <td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right;">${money(i.amount)}</td>
      </tr>`,
    )
    .join('')

  const noteBlock = (note || '').trim()
    ? `<div style="background:#f0fdf4;border-left:4px solid #15803d;padding:12px 16px;border-radius:8px;margin:12px 0;color:#166534;line-height:1.5;white-space:pre-wrap;">${esc((note || '').trim())}</div>`
    : ''

  return `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1a1a1a;">
    <h1 style="color:#7c2d91;font-size:20px;margin-bottom:2px;">${business}</h1>
    <p style="color:#888;margin-top:0;">Rental Receipt · Recibo de alquiler</p>
    ${acceptedPaymentsHtml(info.zelleNumber)}
    ${noteBlock}

    <p style="margin:16px 0 4px;"><strong>${customerName(order.customer) || 'Customer'}</strong></p>
    <p style="color:#555;margin:0;font-size:14px;">
      Event ${fmtDate(order.event.eventDate)} ${fmtTime(order.event.deliveryTime)}
      &nbsp;→&nbsp; Pickup ${fmtDate(order.event.pickupDate || order.event.eventDate)} ${fmtTime(order.event.pickupTime)}
    </p>

    <table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:14px;">
      <thead>
        <tr style="color:#888;text-align:left;">
          <th style="padding-bottom:4px;">Item · Artículo</th>
          <th style="padding-bottom:4px;text-align:center;">Qty · Cant.</th>
          <th style="padding-bottom:4px;text-align:right;">Amount · Monto</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <table style="width:100%;margin-top:16px;font-size:14px;">
      <tr><td style="color:#555;">Delivery · Entrega</td><td style="text-align:right;">${money(order.totals.deliveryFee)}</td></tr>
      <tr><td style="color:#555;">Subtotal</td><td style="text-align:right;">${money(order.totals.subtotal)}</td></tr>
      <tr><td style="color:#555;">Tax · Impuesto</td><td style="text-align:right;">${money(order.totals.tax)}</td></tr>
      <tr><td style="font-weight:bold;padding-top:6px;">Total</td><td style="text-align:right;font-weight:bold;padding-top:6px;">${money(order.totals.total)}</td></tr>
      <tr><td style="color:#555;">Down payment paid · Anticipo pagado${order.depositPaidAt ? ` (${fmtDate(order.depositPaidAt)})` : ''}</td><td style="text-align:right;">${money(order.totals.deposit)}</td></tr>
      <tr><td style="color:#555;">Balance paid · Saldo pagado${order.balancePaidAt ? ` (${fmtDate(order.balancePaidAt)})` : ''}</td><td style="text-align:right;">${money(order.totals.balance)}</td></tr>
      ${order.securityDeposit && order.securityDeposit > 0
        ? `<tr><td style="color:#555;padding-top:8px;">Security deposit (refundable) · Depósito reembolsable${order.securityDepositReturnedAt ? ` — returned · devuelto ${fmtDate(order.securityDepositReturnedAt)}` : ''}</td><td style="text-align:right;padding-top:8px;">${money(order.securityDeposit)}</td></tr>`
        : ''}
    </table>

    <p style="margin-top:20px;padding:12px;background:#f0fdf4;border-radius:8px;color:#15803d;text-align:center;font-weight:bold;">
      Thank you for your business! · ¡Gracias por su preferencia! 🎉
    </p>

    <p style="color:#999;font-size:12px;margin-top:20px;">
      ${esc(info.businessPhone)}<br/>
      ${esc(info.businessAddress)}
    </p>
  </div>`
}
