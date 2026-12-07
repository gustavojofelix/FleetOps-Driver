import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { InspectionIssue } from '../../../../core/domain/inspection-rules';
import { TranslationKey } from '../../../../core/i18n/translation-key';
import { AttachmentRef } from '../../../../core/models/attachment-ref';
import { InspectionCategory, InspectionItem, InspectionResult } from '../../../../core/models/inspection-item';
import { Icon } from '../../../../shared/components/icon/icon';
import { PhotoAttachment } from '../../../../shared/components/photo-attachment/photo-attachment';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

interface CategoryGroup {
  category: InspectionCategory;
  items: InspectionItem[];
}

const RESULTS: readonly { value: InspectionResult; labelKey: TranslationKey }[] = [
  { value: 'pass', labelKey: 'inspection.results.pass' },
  { value: 'fail', labelKey: 'inspection.results.fail' },
  { value: 'na', labelKey: 'inspection.results.na' },
];

/** Checklist grouped by category. Each item: pass / fail / not applicable, notes and photos on failure. */
@Component({
  selector: 'app-inspection-checklist',
  imports: [Icon, PhotoAttachment, TranslatePipe],
  templateUrl: './inspection-checklist.html',
  styleUrl: './inspection-checklist.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InspectionChecklist {
  readonly items = input.required<readonly InspectionItem[]>();
  readonly issues = input<readonly InspectionIssue[]>([]);
  readonly disabled = input(false);
  readonly itemChange = output<InspectionItem>();

  protected readonly results = RESULTS;

  protected readonly groups = computed<CategoryGroup[]>(() => {
    const groups: CategoryGroup[] = [];
    for (const item of this.items()) {
      const group = groups.find((g) => g.category === item.category);
      if (group) {
        group.items.push(item);
      } else {
        groups.push({ category: item.category, items: [item] });
      }
    }
    return groups;
  });

  protected readonly answered = computed(() => this.items().filter((item) => item.result !== null).length);

  protected categoryKey(category: InspectionCategory): TranslationKey {
    return `inspection.categories.${category}`;
  }

  protected itemKey(code: string): TranslationKey {
    return `inspection.items.${code}` as TranslationKey;
  }

  protected issueFor(code: string): InspectionIssue | undefined {
    return this.issues().find((issue) => issue.itemCode === code);
  }

  protected issueKey(issue: InspectionIssue): TranslationKey {
    return `inspection.issues.${issue.code}`;
  }

  protected setResult(item: InspectionItem, result: InspectionResult): void {
    this.itemChange.emit({ ...item, result });
  }

  protected setNotes(item: InspectionItem, event: Event): void {
    this.itemChange.emit({ ...item, notes: (event.target as HTMLTextAreaElement).value });
  }

  protected setPhotos(item: InspectionItem, photos: AttachmentRef[]): void {
    this.itemChange.emit({ ...item, photos });
  }
}
