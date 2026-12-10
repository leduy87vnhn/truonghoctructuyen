import { PageHead, useApi } from '../../ui.jsx';
import GradesView from './GradesView.jsx';

export default function StudentGrades() {
  const assignmentGrades = useApi('/v1/portal/assignment-grades');
  const publications = useApi('/v1/portal/grades');
  return <div className="stack"><PageHead title="Điểm của tôi" /><GradesView assignmentGrades={assignmentGrades} publications={publications} /></div>;
}
