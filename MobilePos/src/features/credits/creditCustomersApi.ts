import { supabase } from '@/lib/supabaseClient';
import { fetchAllRows } from '@/lib/fetchAllRows';

export interface CustomerRow {
  id: string;
  shop_id: string;
  name: string;
  phone: string | null;
  nic: string | null;
  address: string | null;
  credit_limit: number | null;
  notes: string | null;
  is_active: boolean | null;
  created_at: string;
  updated_at: string | null;
}

export interface CreditOrderItem {
  id: string;
  orderNo: string;
  totalAmount: number;
  creditAmount: number;
  cashierName: string | null;
  note: string | null;
  createdAt: string;
}

export interface CreditPaymentItem {
  id: string;
  amount: number;
  paymentMethod: string;
  referenceNo: string | null;
  notes: string | null;
  paymentDate: string;
  receivedBy: string | null;
  createdAt: string;
}

export interface CreditLedgerEntry {
  id: string;
  type: 'credit' | 'payment';
  title: string;
  subtitle: string;
  amount: number;
  date: string;
  method?: string;
}

export interface CreditCustomerSummary {
  id: string;
  name: string;
  phone: string | null;
  nic: string | null;
  address: string | null;
  notes: string | null;
  creditLimit: number;
  isActive: boolean;
  totalCredit: number;
  totalPaid: number;
  balance: number;
  isOverLimit: boolean;
  orderCount: number;
  paymentCount: number;
  lastActivityAt: string | null;
  orders: CreditOrderItem[];
  payments: CreditPaymentItem[];
  ledger: CreditLedgerEntry[];
}

export interface CreditCustomersOverview {
  customers: CreditCustomerSummary[];
  totalOutstanding: number;
  totalCreditIssued: number;
  totalCollected: number;
  debtorsCount: number;
  overLimitCount: number;
}

interface RawCreditOrderRow {
  id: string;
  order_no: string | null;
  total_amount: number | string | null;
  credit_amount: number | string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  cashier_name: string | null;
  note: string | null;
  status: string | null;
  created_at: string;
}

interface RawCustomerPaymentRow {
  id: string;
  customer_id: string | null;
  customer_name: string | null;
  order_id: string | null;
  amount: number | string | null;
  payment_method: string | null;
  reference_no: string | null;
  notes: string | null;
  payment_date: string | null;
  received_by: string | null;
  created_at: string;
}

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export const creditCustomersApi = {
  /**
   * Fetches all credit customers, their credit orders (`orders.is_credit = true`),
   * and repayments (`customer_payments`) for the active branch (`shop_id`).
   */
  getOverview: async (branchId: string): Promise<CreditCustomersOverview> => {
    if (!branchId) {
      return {
        customers: [],
        totalOutstanding: 0,
        totalCreditIssued: 0,
        totalCollected: 0,
        debtorsCount: 0,
        overLimitCount: 0,
      };
    }

    const [customersRows, creditOrderRows, paymentRows] = await Promise.all([
      fetchAllRows<CustomerRow>(() =>
        supabase
          .from('customers')
          .select('id, shop_id, name, phone, nic, address, credit_limit, notes, is_active, created_at, updated_at')
          .eq('shop_id', branchId)
          .order('name', { ascending: true })
          .order('id', { ascending: true })
      ),
      fetchAllRows<RawCreditOrderRow>(() =>
        supabase
          .from('orders')
          .select(
            'id, order_no, total_amount, credit_amount, customer_id, customer_name, customer_phone, cashier_name, note, status, created_at'
          )
          .eq('shop_id', branchId)
          .eq('is_credit', true)
          .neq('status', 'cancelled')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
      ),
      fetchAllRows<RawCustomerPaymentRow>(() =>
        supabase
          .from('customer_payments')
          .select(
            'id, customer_id, customer_name, order_id, amount, payment_method, reference_no, notes, payment_date, received_by, created_at'
          )
          .eq('shop_id', branchId)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
      ),
    ]);

    const customerMap = new Map<string, CreditCustomerSummary>();

    for (const c of customersRows) {
      customerMap.set(c.id, {
        id: c.id,
        name: c.name?.trim() || 'Unnamed Customer',
        phone: c.phone || null,
        nic: c.nic || null,
        address: c.address || null,
        notes: c.notes || null,
        creditLimit: toNum(c.credit_limit),
        isActive: c.is_active !== false,
        totalCredit: 0,
        totalPaid: 0,
        balance: 0,
        isOverLimit: false,
        orderCount: 0,
        paymentCount: 0,
        lastActivityAt: c.updated_at || c.created_at || null,
        orders: [],
        payments: [],
        ledger: [],
      });
    }

    const ensureCustomerEntry = (
      customerId: string | null,
      fallbackName: string | null,
      fallbackPhone: string | null
    ): CreditCustomerSummary => {
      const key = customerId || `name:${(fallbackName || 'Walk-in Credit').trim().toLowerCase()}`;
      const existing = customerMap.get(key);
      if (existing) {
        if (!existing.phone && fallbackPhone) existing.phone = fallbackPhone;
        return existing;
      }
      const created: CreditCustomerSummary = {
        id: key,
        name: fallbackName?.trim() || 'Credit Customer',
        phone: fallbackPhone || null,
        nic: null,
        address: null,
        notes: null,
        creditLimit: 0,
        isActive: true,
        totalCredit: 0,
        totalPaid: 0,
        balance: 0,
        isOverLimit: false,
        orderCount: 0,
        paymentCount: 0,
        lastActivityAt: null,
        orders: [],
        payments: [],
        ledger: [],
      };
      customerMap.set(key, created);
      return created;
    };

    for (const o of creditOrderRows) {
      const creditAmt = toNum(o.credit_amount) > 0 ? toNum(o.credit_amount) : toNum(o.total_amount);
      const entry = ensureCustomerEntry(o.customer_id, o.customer_name, o.customer_phone);

      const orderItem: CreditOrderItem = {
        id: o.id,
        orderNo: o.order_no || o.id.slice(0, 8).toUpperCase(),
        totalAmount: toNum(o.total_amount),
        creditAmount: creditAmt,
        cashierName: o.cashier_name || null,
        note: o.note || null,
        createdAt: o.created_at,
      };

      entry.orders.push(orderItem);
      entry.totalCredit += creditAmt;
      entry.orderCount += 1;

      entry.ledger.push({
        id: `order-${o.id}`,
        type: 'credit',
        title: `Credit Order #${orderItem.orderNo}`,
        subtitle: orderItem.cashierName ? `Cashier: ${orderItem.cashierName}` : 'Credit purchase',
        amount: creditAmt,
        date: o.created_at,
      });

      if (!entry.lastActivityAt || o.created_at > entry.lastActivityAt) {
        entry.lastActivityAt = o.created_at;
      }
    }

    for (const p of paymentRows) {
      const paidAmt = toNum(p.amount);
      const entry = ensureCustomerEntry(p.customer_id, p.customer_name, null);

      const paymentItem: CreditPaymentItem = {
        id: p.id,
        amount: paidAmt,
        paymentMethod: (p.payment_method || 'CASH').toUpperCase(),
        referenceNo: p.reference_no || null,
        notes: p.notes || null,
        paymentDate: p.payment_date || p.created_at,
        receivedBy: p.received_by || null,
        createdAt: p.created_at,
      };

      entry.payments.push(paymentItem);
      entry.totalPaid += paidAmt;
      entry.paymentCount += 1;

      const subParts = [paymentItem.paymentMethod];
      if (paymentItem.referenceNo) subParts.push(`Ref: ${paymentItem.referenceNo}`);
      if (paymentItem.notes) subParts.push(paymentItem.notes);

      entry.ledger.push({
        id: `pay-${p.id}`,
        type: 'payment',
        title: 'Payment Received',
        subtitle: subParts.join(' • '),
        amount: paidAmt,
        date: p.created_at || p.payment_date || '',
        method: paymentItem.paymentMethod,
      });

      const ts = p.created_at || p.payment_date || '';
      if (ts && (!entry.lastActivityAt || ts > entry.lastActivityAt)) {
        entry.lastActivityAt = ts;
      }
    }

    const customers: CreditCustomerSummary[] = [];
    let totalOutstanding = 0;
    let totalCreditIssued = 0;
    let totalCollected = 0;
    let debtorsCount = 0;
    let overLimitCount = 0;

    for (const entry of customerMap.values()) {
      entry.balance = Math.max(0, Number((entry.totalCredit - entry.totalPaid).toFixed(2)));
      entry.isOverLimit = entry.creditLimit > 0 && entry.balance > entry.creditLimit;
      entry.ledger.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));

      totalOutstanding += entry.balance;
      totalCreditIssued += entry.totalCredit;
      totalCollected += entry.totalPaid;
      if (entry.balance > 0) debtorsCount += 1;
      if (entry.isOverLimit) overLimitCount += 1;

      customers.push(entry);
    }

    // Sort highest outstanding balance first, then alphabetically
    customers.sort((a, b) => {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return a.name.localeCompare(b.name);
    });

    return {
      customers,
      totalOutstanding: Number(totalOutstanding.toFixed(2)),
      totalCreditIssued: Number(totalCreditIssued.toFixed(2)),
      totalCollected: Number(totalCollected.toFixed(2)),
      debtorsCount,
      overLimitCount,
    };
  },
};
