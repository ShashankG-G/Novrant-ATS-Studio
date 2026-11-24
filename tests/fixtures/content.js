'use strict';
// Synthetic persona used for generated fixtures (not a real person).
module.exports = {
  name: 'Aarav Menon', headline: 'Senior Backend Engineer',
  email: 'aarav.menon@example.com', phone: '+91 98450 12345', linkedin: 'linkedin.com/in/aaravmenon', city: 'Bengaluru, India',
  summary: 'Backend engineer with 6 years building Python and FastAPI services on AWS. Led a payments platform serving 2M users.',
  skills: [['Languages', 'Python, Java, SQL, Go'], ['Backend', 'FastAPI, Django, REST, Kafka, Redis'], ['Cloud & DevOps', 'AWS, Docker, Kubernetes, Terraform, GitHub Actions, CI/CD'], ['Data', 'PostgreSQL, MySQL, Airflow, Snowflake']],
  jobs: [
    { title: 'Senior Backend Engineer', company: 'Finlytics', loc: 'Bengaluru', dates: 'Mar 2021 – Present', bullets: ['Cut p95 API latency from 800 ms to 220 ms by moving hot paths to Redis and async FastAPI', 'Built a Kafka event pipeline processing 4M events per day with zero data loss', 'Mentored 4 engineers and introduced CI/CD with GitHub Actions, reducing release time by 60%'] },
    { title: 'Software Engineer', company: 'CloudNest', loc: 'Pune', dates: 'Jul 2018 – Feb 2021', bullets: ['Migrated 12 services to Docker and Kubernetes on AWS, saving 30% infra cost', 'Designed PostgreSQL schemas and Airflow ETL jobs feeding Snowflake dashboards', 'Wrote pytest suites that raised coverage from 45% to 85%'] },
  ],
  projects: [{ name: 'OpenLedger', dates: '2020', bullets: ['Open-source double-entry ledger in Go with 900 GitHub stars'] }],
  edu: [{ line: 'B.Tech, Computer Science', school: 'NIT Calicut', dates: '2014 – 2018' }],
  certs: ['AWS Certified Solutions Architect – Associate', 'Certified Kubernetes Application Developer'],
};
