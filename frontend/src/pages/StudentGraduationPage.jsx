// Person 7 (Sprint 2): the Advising Student's graduation page.
//   Req 114  my accepted graduation plan (visible only after the Coordinator accepts it)
//   Req 115  the status and Coordinator response of exit-exam requests submitted for me
import { Alert, Card, ErrorText, Loading, Page, fmtDateTime, useApi } from '../ui';
import { ExitExamSummary } from './GraduationPages';
import { PlanReadOnly } from './GraduationReviewPages';

export function StudentGraduationPage() {
  const plan = useApi('/graduation-plans/me');
  const exams = useApi('/exit-exams/me');
  const p = plan.data?.plan;

  return (
    <Page title="Graduation plan" subtitle="How you will complete your remaining courses in the next Winter, Spring and Summer terms, once your advisor's plan is accepted.">
      <Card title="My graduation plan">
        {plan.loading && !plan.data && <Loading />}
        <ErrorText>{plan.error}</ErrorText>
        {plan.data && !p && (
          <Alert tone="info">
            You do not have an accepted graduation plan yet. Your advisor prepares it and the Coordinator reviews it; it appears here as soon as it is accepted.
          </Alert>
        )}
        {p && (
          <>
            <Alert tone="success">
              Accepted on {fmtDateTime(p.decision?.at)}{p.decision?.byName ? ` by ${p.decision.byName}` : ''}. Prepared by {p.advisor?.fullName ?? 'your advisor'}.
              {p.decision?.note ? ` Note: “${p.decision.note}”` : ''}
            </Alert>
            <PlanReadOnly plan={p} />
          </>
        )}
      </Card>

      <Card title="Exit-exam requests">
        {exams.loading && !exams.data && <Loading />}
        <ErrorText>{exams.error}</ErrorText>
        {exams.data && exams.data.requests.length === 0 && (
          <p className="text-sm text-gray-500">No exit exam has been requested for you. Your advisor may request one if your only remaining failed course cannot be repeated before graduation.</p>
        )}
        {exams.data && exams.data.requests.length > 0 && (
          <div className="space-y-2">{exams.data.requests.map((r) => <ExitExamSummary key={r.id} request={r} />)}</div>
        )}
      </Card>
    </Page>
  );
}
