import { Expense } from '../../core/models/expense';

export abstract class ExpenseRepository {
  abstract listMine(): Promise<Expense[]>;
  abstract getById(id: string): Promise<Expense | null>;
  /** `expectedVersion` is `null` for a new record. */
  abstract save(expense: Expense, expectedVersion: number | null): Promise<Expense>;
  /** Only drafts that never left the device may be deleted. */
  abstract deleteDraft(id: string): Promise<void>;
}
