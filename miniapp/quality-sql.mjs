// Every match is tied to the current source fingerprint; edits invalidate old metadata.
export const QUALITY_JOIN=' LEFT JOIN job_cloud_pilot_quality q ON q.source=p.source AND q.message_id=p.message_id AND q.fingerprint=p.fingerprint AND q.version=1 ';
export const DUPLICATE_MATCH=`SELECT qp.source,qp.message_id FROM job_cloud_pilot_quality oq JOIN job_cloud_pilot_posts qp ON qp.source=oq.source AND qp.message_id=oq.message_id AND qp.fingerprint=oq.fingerprint WHERE q.content_key!='' AND oq.content_key=q.content_key AND oq.version=1 AND (julianday(qp.published_at)<julianday(p.published_at) OR julianday(qp.published_at)=julianday(p.published_at) AND (qp.source<p.source OR qp.source=p.source AND qp.message_id<p.message_id)) ORDER BY julianday(qp.published_at),qp.source,qp.message_id LIMIT 1`;
export const DUPLICATE_EXISTS='EXISTS('+DUPLICATE_MATCH+')';
export function ageSQL(time){return{sql:'julianday(p.published_at)<julianday(?)',value:new Date(time-30*86400000).toISOString()};}
