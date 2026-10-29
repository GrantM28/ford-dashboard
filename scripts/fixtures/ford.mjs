// Synthetic contract fixture. No owner VINs, coordinates, or vehicle IDs.
export const garage={vin:'TESTVIN00000000001',vehicleType:'2022 Ford Test EV',modelName:'Test EV',modelYear:'2022',color:'TEST GRAY ',engineType:'BEV'};
const updated='2025-01-02T12:00:00Z';
const field=value=>({value,updateTime:updated});
export const telemetry={vin:garage.vin,vehicleId:'fixture-vehicle',updateTime:updated,metrics:{
 xevBatteryStateOfCharge:field(64),xevBatteryActualStateOfCharge:field(62.5),batteryStateOfCharge:{...field(35),vehicleBattery:'PRIMARY_BATTERY'},xevBatteryRange:field(250),odometer:field(12000),outsideTemperature:field(0),ambientTemp:field(15),batteryVoltage:field(12.7),xevBatteryVoltage:field(350),xevBatteryCapacity:field(90),xevBatteryEnergyRemaining:field(57),xevBatteryTemperature:field(20),speed:field(0),ignitionStatus:field('OFF'),gearLeverPosition:field('PARK'),hoodStatus:field('AJAR'),parkingBrakeStatus:field('OFF'),xevPlugChargerStatus:field('DISCONNECTED'),xevBatteryChargerCurrentOutput:field(0),xevBatteryChargerVoltageOutput:field(0),displaySystemOfMeasure:field('IMPERIAL'),
 doorLockStatus:[{...field('UNLOCKED'),vehicleDoor:'ALL_DOORS'}],doorStatus:[{...field('CLOSED'),vehicleDoor:'FRONT_LEFT'}],windowStatus:[{...field({doubleRange:{lowerBound:0,upperBound:0}}),vehicleWindow:'FRONT_LEFT'}],
 tirePressure:['FRONT_LEFT','FRONT_RIGHT','REAR_LEFT','REAR_RIGHT'].map((vehicleWheel,index)=>({...field(220+index),vehicleWheel,...(index<2?{wheelPlacardFront:270}:{wheelPlacardRear:270})})),tirePressureStatus:['FRONT_LEFT','FRONT_RIGHT','REAR_LEFT','REAR_RIGHT'].map((vehicleWheel,index)=>({...field(index===0?'LOW':'NORMAL'),vehicleWheel})),
 position:{...field({location:{lat:0,lon:0,alt:0},gpsCoordinateMethod:'INFERRED'})},
 configurations:{xevDepartureSchedulesSetting:{...field({departureLocations:[{departureSchedules:[{scheduleId:'fixture-on',scheduleStatus:'ON',schedule:{timeZone:'LOCAL_TIME',weeklySchedule:{dayOfWeek:'WEDNESDAY',timeOfDay:'08:15'}}},{scheduleId:'fixture-off',scheduleStatus:'OFF',schedule:{timeZone:'LOCAL_TIME',weeklySchedule:{dayOfWeek:'SUNDAY',timeOfDay:'00:00'}}}]}]})}}
}};
export const responses={garage,telemetry,alerts:[],wallbox:{status:'Unavailable for fixture'},'charge-schedules':{schedules:[]},'departure-times':{}};
