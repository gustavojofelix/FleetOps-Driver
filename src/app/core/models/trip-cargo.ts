export interface CargoLine {
  id: string;
  description: string;
  unit: string;
  quantity: number;
}

export interface TripCargo {
  description: string;
  weightKg: number | null;
  hazardous: boolean;
  containerNumbers: string[];
  sealNumbers: string[];
  lines: CargoLine[];
}
