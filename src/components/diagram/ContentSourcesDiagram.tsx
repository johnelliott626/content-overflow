import ArchitectureDiagram from './ArchitectureDiagram';
import { contentSourcesDiagram } from './content-sources-data';

/** Island entry point for the Content Sources architecture page. */
export default function ContentSourcesDiagram() {
  return <ArchitectureDiagram spec={contentSourcesDiagram} />;
}
