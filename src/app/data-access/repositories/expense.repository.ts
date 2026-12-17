import { Expense } from '../../core/models/expense';

export abstract class ExpenseRepository {
  /**
   * Brings the copy on this device up to date, if there is a backend and a connection. The reads
   * below never wait for the network.
   */
  async refresh(force = false): Promise<void> {
    void force;
  }
  abstract listMine(): Promise<Expense[]>;
  abstract getById(id: string): Promise<Expense | null>;
  /** `expectedVersion` is `null` for a new record. */
  abstract save(expense: Expense, expectedVersion: number | null): Promise<Expense>;
  /** Only drafts that never left the device may be deleted. */
  abstract deleteDraft(id: string): Promise<void>;
}
