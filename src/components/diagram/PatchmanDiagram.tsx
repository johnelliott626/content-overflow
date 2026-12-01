import ArchitectureDiagram from './ArchitectureDiagram';
import { patchmanDiagram } from './patchman-data';

/** Island entry point for the Patchman Engine architecture page. */
export default function PatchmanDiagram() {
  return <ArchitectureDiagram spec={patchmanDiagram} />;
}
