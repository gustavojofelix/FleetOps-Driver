import { inject, Pipe, PipeTransform } from '@angular/core';
import { DateStyle, LocaleFormatService } from '../../core/i18n/locale-format.service';
import { Money } from '../../core/models/money';

@Pipe({ name: 'appDate', pure: false })
export class AppDatePipe implements PipeTransform {
  private readonly format = inject(LocaleFormatService);

  transform(value: string | Date | null | undefined, style: DateStyle = 'date'): string {
    return this.format.date(value, style);
  }
}

@Pipe({ name: 'money', pure: false })
export class MoneyPipe implements PipeTransform {
  private readonly format = inject(LocaleFormatService);

  transform(value: Money | null | undefined): string {
    return this.format.money(value);
  }
}

@Pipe({ name: 'appNumber', pure: false })
export class AppNumberPipe implements PipeTransform {
  private readonly format = inject(LocaleFormatService);

  transform(value: number | null | undefined, maximumFractionDigits = 0): string {
    return this.format.number(value, maximumFractionDigits);
  }
}
