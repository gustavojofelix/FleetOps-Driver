import { ComponentFixture } from '@angular/core/testing';

/** Waits for async work (IndexedDB, effects) and re-renders. */
export async function settle<T>(fixture: ComponentFixture<T>, rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
  }
}

export function text<T>(fixture: ComponentFixture<T>): string {
  return (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';
}

export function buttonByText<T>(fixture: ComponentFixture<T>, label: string): HTMLButtonElement {
  const button = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label));
  if (!button) {
    throw new Error(`Button "${label}" not found`);
  }
  return button;
}

export function setInputValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string, event = 'input'): void {
  element.value = value;
  element.dispatchEvent(new Event(event));
}
