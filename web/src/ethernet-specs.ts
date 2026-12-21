// Optional switch comparisons, separate from the installed, priced catalog.
// One publication backs all numerical fields on a card. Check the entire card together.
interface Card {
  id: string;
  name: string;
  publisher: string;
  url: string;
  checked: string;
}

export interface SwitchCard extends Card {
  rackUnits: number;
  ports400?: number;
  ports800?: number;
}

const arista = {
  publisher: 'Arista', checked: '2026-12-21',
  url: 'https://www.arista.com/en/products/7060x6-series/specifications',
};
export const ETHERNET_SWITCHES: SwitchCard[] = [
  {...arista, id: '32pe', name: '7060X6-32PE', rackUnits: 1, ports400: 64, ports800: 32},
  {...arista, id: '64pe', name: '7060X6-64PE', rackUnits: 2, ports400: 128, ports800: 64},
  {
    id: 'gx2a', name: 'N9364D-GX2A', publisher: 'Cisco', checked: '2026-12-21', rackUnits: 2, ports400: 64,
    url: 'https://www.cisco.com/site/us/en/products/collateral/networking/switches/nexus-9000-series-switches/nexus-9300-gx2-series-fixed-switches-data-sheet.html',
  },
  {
    id: 'sg2', name: 'N9364E-SG2', publisher: 'Cisco', checked: '2026-12-21', rackUnits: 2, ports800: 64,
    url: 'https://www.cisco.com/c/en/us/products/collateral/switches/nexus-9000-series-switches/nexus-9364e-sg2-switch-ds.html',
  },
];

// Compute-side assumptions only. Extrapolate one server or board to the rack in
// the catalog. The selected plane layout and rail grouping are teaching choices.
export interface EndpointCard extends Card {
  linksPerGpu: number;
  nicGbps: number;
}
export const ETHERNET_ENDPOINTS: EndpointCard[] = [
  {
    id: 'mi355', name: 'MI355X Pollara', publisher: 'Oracle', checked: '2026-12-21', linksPerGpu: 1, nicGbps: 400,
    url: 'https://docs.oracle.com/en-us/iaas/Content/Compute/gpu-quick-start/amd/MI355X/README-MI355X-Pollara.htm',
  },
  {
    id: 'helios', name: 'Helios MI455X', publisher: 'Supermicro', checked: '2026-12-21', linksPerGpu: 2, nicGbps: 800,
    url: 'https://www.supermicro.com/en/products/rack/srs-helios-orw1-m0',
  },
];
