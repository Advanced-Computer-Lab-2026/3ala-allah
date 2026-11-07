// Req 94: renders the receipt object from extraHoursFinance.receiptOf() into a PDF (pdfkit, already used by Req 56).
// A deferred-payment confirmation gets its own title and a "not a payment receipt" line, never the word "Receipt".
const INK = '#1B2A41';
const MUTED = '#5B6777';
const LINE = '#C9D1DA';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '-');

function renderReceiptPdf(receipt) {
  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `${receipt.title} ${receipt.request_number}` } });
  const row = (label, value) => {
    const y = doc.y;
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(label, 50, y, { width: 170 });
    doc.font('Helvetica-Bold').fillColor(INK).text(String(value ?? '-'), 220, y, { width: 325 });
    doc.moveDown(0.35);
  };
  const rule = () => { doc.moveDown(0.4); doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor(LINE).stroke(); doc.moveDown(0.6); };

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(18).text('German University in Cairo');
  doc.font('Helvetica').fontSize(11).fillColor(MUTED).text('Extra credit hours');
  doc.moveDown(0.6);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(receipt.title);
  if (receipt.note) doc.font('Helvetica-Oblique').fontSize(10).fillColor(MUTED).text(receipt.note);
  rule();

  row('Student', `${receipt.student.name} (${receipt.student.student_id})`);
  row('Extra-hours request', receipt.request_number);
  if (receipt.kind === 'PAYMENT_RECEIPT') {
    row('Amount paid', `EGP ${receipt.amount_paid_egp}`);
    row('Payment method', receipt.payment_method);
    row('Transaction reference', receipt.transaction_reference);
    row('Payment date', day(receipt.paid_at));
  } else {
    row('Installment', receipt.installment?.label);
    if (receipt.installment?.due_date) row('Installment due date', day(receipt.installment.due_date));
    row('Amount due', `EGP ${receipt.amount_due_egp}`);
    row('Deferred-charge reference', receipt.deferred_charge_reference);
    row('Confirmation date', day(receipt.confirmed_at));
  }
  row('Status', receipt.status_label);
  if (receipt.reversal) {
    row(receipt.reversal.type === 'REFUND' ? 'Refunded' : 'Charge cancelled', `EGP ${receipt.reversal.amount_egp} on ${day(receipt.reversal.at)}`);
    row('Reason', receipt.reversal.reason);
  }

  if (receipt.courses.length) {
    rule();
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text('Courses');
    doc.moveDown(0.3);
    receipt.courses.forEach((c) => {
      row(`${c.course_code} ${c.course_name ?? ''}`.trim(), `${c.credit_hours} h x EGP ${c.price_per_hour_egp} = EGP ${c.subtotal_egp}${c.repeated ? ' (repeated)' : ''}`);
    });
    if (receipt.total_hours != null) row('Total extra hours', receipt.total_hours);
  }
  rule();
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`System generated on ${day(new Date())}. Record ${receipt.record_id}.`);
  return doc;
}

module.exports = { renderReceiptPdf };
