export declare const SHIPPED_TREES: string[];
export declare const BUILD_CONFIG_FILES: string[];
export declare const SHIPMENT_SCAN_GAPS: string;
export declare function externalToolShipmentErrors(opts: {
  root: string;
  entries: Array<Record<string, unknown>>;
  cacheDirs?: string[];
  markers?: string[];
}): string[];
