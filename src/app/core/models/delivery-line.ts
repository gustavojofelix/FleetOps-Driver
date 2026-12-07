export interface DeliveryLine {
  cargoLineId: string;
  description: string;
  unit: string;
  expectedQuantity: number;
  deliveredQuantity: number;
  damagedQuantity: number;
  remarks: string;
}
