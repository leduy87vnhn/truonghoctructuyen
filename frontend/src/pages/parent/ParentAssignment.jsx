import { useParams, useSearchParams } from 'react-router-dom';
import { useApi } from '../../ui.jsx';
import LearnerAssignment from '../student/LearnerAssignment.jsx';

// Phụ huynh xem bài của con và nộp thay (theo quyền giám hộ giáo viên cấp).
export default function ParentAssignment() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const child = params.get('child') || '';
  const item = useApi(`/parent/assignments/${id}${child ? `?childId=${child}` : ''}`, [id, child]);
  return (
    <LearnerAssignment
      item={item}
      who={item.data ? `Con: ${item.data.student_name}` : null}
      canSubmit={Boolean(item.data?.can_submit)}
      submitUrl={item.data ? `/parent/submissions/${item.data.submission_id}/versions` : ''}
    />
  );
}
