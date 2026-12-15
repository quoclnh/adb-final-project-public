import type {NextConfig} from 'next'
const config:NextConfig={outputFileTracingIncludes:{'/api/workspace':['./database/queries/*.sql']}}
export default config
