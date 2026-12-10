import { useParams } from 'react-router-dom';
import { useApi } from '../../ui.jsx';
import LearnerAssignment from './LearnerAssignment.jsx';

export default function StudentAssignment() {
  const { id } = useParams();
  const item = useApi(`/v1/portal/assignments/${id}`, [id]);
  return <LearnerAssignment item={item} submitUrl={item.data ? `/v1/portal/submissions/${item.data.submission_id}/versions` : ''} />;
}
