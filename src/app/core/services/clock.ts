import { Injectable } from '@angular/core';

/** Injectable time source so domain rules and tests do not depend on the wall clock directly. */
@Injectable({ providedIn: 'root' })
export class Clock {
  now(): Date {
    return new Date();
  }

  nowIso(): string {
    return this.now().toISOString();
  }
}
