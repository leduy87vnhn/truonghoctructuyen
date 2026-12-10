import { ChildSelect, useChild } from './ParentHome.jsx';
import { PageHead, Spinner, useApi } from '../../ui.jsx';
import GradesView from '../student/GradesView.jsx';

export default function ParentGrades() {
  const { children, id, setId } = useChild();
  const assignmentGrades = useApi(id ? `/parent/children/${id}/assignment-grades` : null, [id]);
  const publications = useApi(id ? `/parent/children/${id}/grades` : null, [id]);
  return (
    <div className="stack">
      <PageHead title="Điểm của con" />
      <ChildSelect {...{ children, id, setId }} />
      {children.loading ? <Spinner /> : id ? <GradesView assignmentGrades={assignmentGrades} publications={publications} /> : null}
    </div>
  );
}
