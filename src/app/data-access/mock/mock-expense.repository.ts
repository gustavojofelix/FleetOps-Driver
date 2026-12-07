import { inject, Injectable } from '@angular/core';
import { SessionStore } from '../../core/auth/session-store';
import { Expense } from '../../core/models/expense';
import { LocalDatabase } from '../../core/storage/local-database';
import { DomainRuleError } from '../../shared/utils/errors';
import { ExpenseRepository } from '../repositories/expense.repository';
import { ScopedCollection } from './scoped-collection';

@Injectable()
export class MockExpenseRepository extends ExpenseRepository {
  private readonly db = inject(LocalDatabase);
  private readonly expenses = new ScopedCollection(
    this.db,
    inject(SessionStore),
    'expenses',
    (expense, session) => expense.driverId === session.driverId,
  );

  async listMine(): Promise<Expense[]> {
    return (await this.expenses.list()).sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));
  }

  getById(id: string): Promise<Expense | null> {
    return this.expenses.get(id);
  }

  save(expense: Expense, expectedVersion: number | null): Promise<Expense> {
    return this.expenses.saveVersioned(expense, expectedVersion);
  }

  async deleteDraft(id: string): Promise<void> {
    const expense = await this.expenses.get(id);
    if (!expense) {
      return;
    }
    if (expense.status !== 'draft') {
      throw new DomainRuleError(['expenses.errors.onlyDraftsDeletable']);
    }
    await this.db.delete('expenses', id);
  }
}
