// makes the kill signal do nothing
process.kill = () => {}

require('../../killport.js').cli()
