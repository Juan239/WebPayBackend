export type TransactionState = "PENDING" | "AUTHORIZED" | "REJECTED" | "CANCELLED";

export interface WebpayCreateResponse {
  token: string;
  url: string;
}

export interface WebpayCommitResponse {
  vci?: string;
  amount: number;
  status: string;
  buy_order: string;
  session_id: string;
  card_detail?: {
    card_number?: string;
  };
  accounting_date?: string;
  transaction_date?: string;
  authorization_code?: string;
  payment_type_code?: string;
  response_code: number;
  installments_number?: number;
  installments_amount?: number;
}

export interface StoredTransaction {
  token: string;
  buyOrder: string;
  sessionId: string;
  amount: number;
  state: TransactionState;
  createdAt: string;
  updatedAt: string;
  result?: WebpayCommitResponse;
}

export interface PendingTransactionInput {
  token: string;
  buyOrder: string;
  sessionId: string;
  amount: number;
}
