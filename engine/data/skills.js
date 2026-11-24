'use strict';
/** Skill taxonomy: canonical | synonyms... (case-insensitive). Used both to read the JD and the resume. */
const RAW = `
python|py|python3
java|java se|java ee|j2ee|core java
javascript|js|ecmascript|es6
typescript|ts
c++|cpp|c plus plus
c#|csharp|c sharp|.net|dotnet|asp.net
go|golang
rust
ruby|ruby on rails|rails
php|laravel
kotlin
swift|swiftui
scala
r language|r programming
sql|t-sql|pl/sql|plsql
nosql
bash|shell scripting|shell
powershell
html|html5
css|css3|sass|scss
react|react.js|reactjs
angular|angularjs
vue|vue.js|vuejs
next.js|nextjs
node.js|nodejs|node
express|express.js
django
flask
fastapi
spring boot|springboot|spring
rest api|restful|rest apis|rest
graphql
grpc
microservices|micro-services|microservice architecture
htmx
tailwind|tailwind css
redux
aws|amazon web services
azure|microsoft azure
gcp|google cloud|google cloud platform
kubernetes|k8s
docker|containers|containerization
terraform
ansible
jenkins
ci/cd|cicd|continuous integration|continuous delivery|continuous deployment
github actions
gitlab ci
git|github|gitlab|bitbucket
linux|unix
nginx
kafka|apache kafka
rabbitmq
redis
postgresql|postgres
mysql
mongodb|mongo
sqlite
oracle database|oracle db
sql server|mssql
dynamodb
elasticsearch|elastic search|opensearch
snowflake
databricks
bigquery
redshift
spark|apache spark|pyspark
hadoop
airflow|apache airflow
dbt
etl|elt|data pipelines|data pipeline
data warehouse|data warehousing
data modeling|data modelling
tableau
power bi|powerbi
looker
excel|advanced excel
pandas
numpy
scikit-learn|sklearn
tensorflow
pytorch
keras
machine learning|ml
deep learning
nlp|natural language processing
computer vision
llm|large language models|large language model
generative ai|genai|gen ai
rag|retrieval augmented generation|retrieval-augmented generation
langchain
prompt engineering
mlops
data science
data analysis|data analytics|analytics
statistics|statistical analysis
a/b testing|ab testing|experimentation
playwright
selenium
cypress
pytest
junit
jest
unit testing|unit tests
test automation|automation testing
tdd|test driven development
agile|scrum|kanban
jira
confluence
devops
sre|site reliability
observability|monitoring
prometheus
grafana
datadog
splunk
new relic
oauth|oauth2|oidc|sso
jwt
security|cybersecurity|information security
owasp
iam
encryption
siem
penetration testing|pentest
system design|distributed systems
scalability|high availability
low latency
multithreading|concurrency
oop|object oriented programming|object-oriented
design patterns
data structures|algorithms|data structures and algorithms
api design
websockets
serverless|lambda|aws lambda
s3
ec2
ecs|eks
cloudformation
iac|infrastructure as code
service mesh|istio
load balancing
sap|sap abap|abap
sap hana
salesforce
servicenow
workday
sharepoint
power automate
power apps
uipath|rpa
mulesoft
informatica
talend
sas
matlab
gxp
21 cfr part 11
validation|computer system validation|csv
sdlc
requirements gathering|requirement analysis
stakeholder management
business analysis|business analyst
product management|product owner
project management|pmp
roadmap
ux|user experience
ui|user interface
figma
accessibility|wcag
mobile development
android
ios
react native
flutter
embedded systems
rtos
verilog|vhdl
fpga
blockchain
solidity
web3
technical writing|documentation
communication|communication skills
leadership|team leadership
mentoring|mentorship
problem solving|problem-solving
collaboration|cross-functional
ownership|end-to-end ownership
`;
const list = RAW.trim().split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const [canonical, ...syn] = l.split('|');
  const terms = [canonical, ...syn].map((t) => t.trim().toLowerCase());
  return { canonical, terms };
});
const SOFT = new Set(['communication', 'leadership', 'mentoring', 'problem solving', 'collaboration', 'ownership', 'technical writing', 'stakeholder management']);
module.exports = { list, SOFT };
