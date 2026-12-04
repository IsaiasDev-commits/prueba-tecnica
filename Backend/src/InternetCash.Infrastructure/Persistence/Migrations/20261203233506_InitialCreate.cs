using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace InternetCash.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "attentionstatus",
                columns: table => new
                {
                    statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    description = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_attentionstatus", x => x.statusid);
                });

            migrationBuilder.CreateTable(
                name: "attentiontype",
                columns: table => new
                {
                    attentiontypeid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    description = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_attentiontype", x => x.attentiontypeid);
                });

            migrationBuilder.CreateTable(
                name: "cash",
                columns: table => new
                {
                    cashid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    cashdescription = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    active = table.Column<bool>(type: "bit", nullable: false),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cash", x => x.cashid);
                });

            migrationBuilder.CreateTable(
                name: "client",
                columns: table => new
                {
                    clientid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    name = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    lastname = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    identification = table.Column<string>(type: "varchar(13)", unicode: false, maxLength: 13, nullable: false),
                    email = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    phonenumber = table.Column<string>(type: "varchar(13)", unicode: false, maxLength: 13, nullable: false),
                    address = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    referenceaddress = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    active = table.Column<bool>(type: "bit", nullable: false),
                    creationdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    usercreate = table.Column<int>(type: "int", nullable: true),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_client", x => x.clientid);
                    table.CheckConstraint("CK_client_address", "LEN([address]) BETWEEN 20 AND 100 AND LEN([referenceaddress]) BETWEEN 20 AND 100");
                    table.CheckConstraint("CK_client_identification", "LEN([identification]) BETWEEN 10 AND 13 AND [identification] NOT LIKE '%[^0-9]%'");
                    table.CheckConstraint("CK_client_phone", "[phonenumber] LIKE '09%' AND LEN([phonenumber]) >= 10 AND [phonenumber] NOT LIKE '%[^0-9]%'");
                });

            migrationBuilder.CreateTable(
                name: "menu",
                columns: table => new
                {
                    menuid = table.Column<int>(type: "int", nullable: false),
                    title = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    route = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    icon = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    menuorder = table.Column<int>(type: "int", nullable: false),
                    active = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_menu", x => x.menuid);
                });

            migrationBuilder.CreateTable(
                name: "methodpayment",
                columns: table => new
                {
                    methodpaymentid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    description = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_methodpayment", x => x.methodpaymentid);
                });

            migrationBuilder.CreateTable(
                name: "rol",
                columns: table => new
                {
                    rolid = table.Column<int>(type: "int", nullable: false),
                    rolname = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_rol", x => x.rolid);
                });

            migrationBuilder.CreateTable(
                name: "service",
                columns: table => new
                {
                    serviceid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    servicename = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    servicedescription = table.Column<string>(type: "nvarchar(150)", maxLength: 150, nullable: false),
                    speedmbps = table.Column<int>(type: "int", nullable: false),
                    price = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    active = table.Column<bool>(type: "bit", nullable: false),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_service", x => x.serviceid);
                });

            migrationBuilder.CreateTable(
                name: "statuscontract",
                columns: table => new
                {
                    statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    description = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_statuscontract", x => x.statusid);
                });

            migrationBuilder.CreateTable(
                name: "userstatus",
                columns: table => new
                {
                    statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    description = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_userstatus", x => x.statusid);
                });

            migrationBuilder.CreateTable(
                name: "rolmenu",
                columns: table => new
                {
                    rol_rolid = table.Column<int>(type: "int", nullable: false),
                    menu_menuid = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_rolmenu", x => new { x.rol_rolid, x.menu_menuid });
                    table.ForeignKey(
                        name: "FK_rolmenu_menu_menu_menuid",
                        column: x => x.menu_menuid,
                        principalTable: "menu",
                        principalColumn: "menuid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_rolmenu_rol_rol_rolid",
                        column: x => x.rol_rolid,
                        principalTable: "rol",
                        principalColumn: "rolid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "device",
                columns: table => new
                {
                    deviceid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    devicename = table.Column<string>(type: "nvarchar(50)", maxLength: 50, nullable: false),
                    service_serviceid = table.Column<int>(type: "int", nullable: false),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_device", x => x.deviceid);
                    table.ForeignKey(
                        name: "FK_device_service_service_serviceid",
                        column: x => x.service_serviceid,
                        principalTable: "service",
                        principalColumn: "serviceid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "user",
                columns: table => new
                {
                    userid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    username = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    fullname = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    email = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    password = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    rol_rolid = table.Column<int>(type: "int", nullable: false),
                    creationdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    usercreate = table.Column<int>(type: "int", nullable: true),
                    userapproval = table.Column<int>(type: "int", nullable: true),
                    dateapproval = table.Column<DateTime>(type: "datetime2", nullable: true),
                    userstatus_statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    failedattempts = table.Column<int>(type: "int", nullable: false),
                    lastlogin = table.Column<DateTime>(type: "datetime2", nullable: true),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_user", x => x.userid);
                    table.CheckConstraint("CK_user_username", "LEN([username]) BETWEEN 8 AND 20");
                    table.ForeignKey(
                        name: "FK_user_rol_rol_rolid",
                        column: x => x.rol_rolid,
                        principalTable: "rol",
                        principalColumn: "rolid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_user_user_userapproval",
                        column: x => x.userapproval,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_user_user_usercreate",
                        column: x => x.usercreate,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_user_userstatus_userstatus_statusid",
                        column: x => x.userstatus_statusid,
                        principalTable: "userstatus",
                        principalColumn: "statusid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "cashsession",
                columns: table => new
                {
                    cashsessionid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    cash_cashid = table.Column<int>(type: "int", nullable: false),
                    user_userid = table.Column<int>(type: "int", nullable: false),
                    startdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    lastactivity = table.Column<DateTime>(type: "datetime2", nullable: false),
                    enddate = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cashsession", x => x.cashsessionid);
                    table.ForeignKey(
                        name: "FK_cashsession_cash_cash_cashid",
                        column: x => x.cash_cashid,
                        principalTable: "cash",
                        principalColumn: "cashid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_cashsession_user_user_userid",
                        column: x => x.user_userid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "contract",
                columns: table => new
                {
                    contractid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    startdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    enddate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    service_serviceid = table.Column<int>(type: "int", nullable: false),
                    statuscontract_statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    client_clientid = table.Column<int>(type: "int", nullable: false),
                    methodpayment_methodpaymentid = table.Column<int>(type: "int", nullable: false),
                    previouscontractid = table.Column<int>(type: "int", nullable: true),
                    usercreate = table.Column<int>(type: "int", nullable: false),
                    creationdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false),
                    rowversion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_contract", x => x.contractid);
                    table.ForeignKey(
                        name: "FK_contract_client_client_clientid",
                        column: x => x.client_clientid,
                        principalTable: "client",
                        principalColumn: "clientid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_contract_contract_previouscontractid",
                        column: x => x.previouscontractid,
                        principalTable: "contract",
                        principalColumn: "contractid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_contract_methodpayment_methodpayment_methodpaymentid",
                        column: x => x.methodpayment_methodpaymentid,
                        principalTable: "methodpayment",
                        principalColumn: "methodpaymentid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_contract_service_service_serviceid",
                        column: x => x.service_serviceid,
                        principalTable: "service",
                        principalColumn: "serviceid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_contract_statuscontract_statuscontract_statusid",
                        column: x => x.statuscontract_statusid,
                        principalTable: "statuscontract",
                        principalColumn: "statusid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_contract_user_usercreate",
                        column: x => x.usercreate,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "passwordreset",
                columns: table => new
                {
                    passwordresetid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    user_userid = table.Column<int>(type: "int", nullable: false),
                    tokenhash = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    createdat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    expiresat = table.Column<DateTime>(type: "datetime2", nullable: false),
                    usedat = table.Column<DateTime>(type: "datetime2", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_passwordreset", x => x.passwordresetid);
                    table.ForeignKey(
                        name: "FK_passwordreset_user_user_userid",
                        column: x => x.user_userid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "turn",
                columns: table => new
                {
                    turnid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    description = table.Column<string>(type: "varchar(7)", unicode: false, maxLength: 7, nullable: false),
                    date = table.Column<DateTime>(type: "datetime2", nullable: false),
                    turndate = table.Column<DateOnly>(type: "date", nullable: false),
                    cash_cashid = table.Column<int>(type: "int", nullable: false),
                    usergestorid = table.Column<int>(type: "int", nullable: false),
                    attentiontype_attentiontypeid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    attentionstatus_statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    usercashierid = table.Column<int>(type: "int", nullable: true),
                    calledat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    attendedat = table.Column<DateTime>(type: "datetime2", nullable: true),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false),
                    rowversion = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_turn", x => x.turnid);
                    table.CheckConstraint("CK_turn_description", "[description] COLLATE Latin1_General_BIN LIKE '[A-Z][A-Z][0-9][0-9][0-9][0-9]'");
                    table.ForeignKey(
                        name: "FK_turn_attentionstatus_attentionstatus_statusid",
                        column: x => x.attentionstatus_statusid,
                        principalTable: "attentionstatus",
                        principalColumn: "statusid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_turn_attentiontype_attentiontype_attentiontypeid",
                        column: x => x.attentiontype_attentiontypeid,
                        principalTable: "attentiontype",
                        principalColumn: "attentiontypeid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_turn_cash_cash_cashid",
                        column: x => x.cash_cashid,
                        principalTable: "cash",
                        principalColumn: "cashid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_turn_user_usercashierid",
                        column: x => x.usercashierid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_turn_user_usergestorid",
                        column: x => x.usergestorid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "usercash",
                columns: table => new
                {
                    user_userid = table.Column<int>(type: "int", nullable: false),
                    cash_cashid = table.Column<int>(type: "int", nullable: false),
                    assigndate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    assignedby = table.Column<int>(type: "int", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_usercash", x => new { x.user_userid, x.cash_cashid });
                    table.ForeignKey(
                        name: "FK_usercash_cash_cash_cashid",
                        column: x => x.cash_cashid,
                        principalTable: "cash",
                        principalColumn: "cashid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_usercash_user_assignedby",
                        column: x => x.assignedby,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_usercash_user_user_userid",
                        column: x => x.user_userid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "usersession",
                columns: table => new
                {
                    sessionid = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    user_userid = table.Column<int>(type: "int", nullable: false),
                    startdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    lastactivity = table.Column<DateTime>(type: "datetime2", nullable: false),
                    enddate = table.Column<DateTime>(type: "datetime2", nullable: true),
                    active = table.Column<bool>(type: "bit", nullable: false),
                    ipaddress = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_usersession", x => x.sessionid);
                    table.ForeignKey(
                        name: "FK_usersession_user_user_userid",
                        column: x => x.user_userid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "payments",
                columns: table => new
                {
                    paymentid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    paymentdate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    client_clientid = table.Column<int>(type: "int", nullable: false),
                    contract_contractid = table.Column<int>(type: "int", nullable: false),
                    amount = table.Column<decimal>(type: "decimal(10,2)", precision: 10, scale: 2, nullable: false),
                    methodpayment_methodpaymentid = table.Column<int>(type: "int", nullable: false),
                    usercashierid = table.Column<int>(type: "int", nullable: false),
                    reference = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_payments", x => x.paymentid);
                    table.ForeignKey(
                        name: "FK_payments_client_client_clientid",
                        column: x => x.client_clientid,
                        principalTable: "client",
                        principalColumn: "clientid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payments_contract_contract_contractid",
                        column: x => x.contract_contractid,
                        principalTable: "contract",
                        principalColumn: "contractid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payments_methodpayment_methodpayment_methodpaymentid",
                        column: x => x.methodpayment_methodpaymentid,
                        principalTable: "methodpayment",
                        principalColumn: "methodpaymentid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_payments_user_usercashierid",
                        column: x => x.usercashierid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "attention",
                columns: table => new
                {
                    attentionid = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    turn_turnid = table.Column<int>(type: "int", nullable: false),
                    client_clientid = table.Column<int>(type: "int", nullable: false),
                    attentiontype_attentiontypeid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    attentionstatus_statusid = table.Column<string>(type: "varchar(3)", unicode: false, maxLength: 3, nullable: false),
                    usercashierid = table.Column<int>(type: "int", nullable: false),
                    attentiondate = table.Column<DateTime>(type: "datetime2", nullable: false),
                    detail = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: true),
                    isdeleted = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_attention", x => x.attentionid);
                    table.ForeignKey(
                        name: "FK_attention_attentionstatus_attentionstatus_statusid",
                        column: x => x.attentionstatus_statusid,
                        principalTable: "attentionstatus",
                        principalColumn: "statusid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_attention_attentiontype_attentiontype_attentiontypeid",
                        column: x => x.attentiontype_attentiontypeid,
                        principalTable: "attentiontype",
                        principalColumn: "attentiontypeid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_attention_client_client_clientid",
                        column: x => x.client_clientid,
                        principalTable: "client",
                        principalColumn: "clientid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_attention_turn_turn_turnid",
                        column: x => x.turn_turnid,
                        principalTable: "turn",
                        principalColumn: "turnid",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_attention_user_usercashierid",
                        column: x => x.usercashierid,
                        principalTable: "user",
                        principalColumn: "userid",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.InsertData(
                table: "attentionstatus",
                columns: new[] { "statusid", "description" },
                values: new object[,]
                {
                    { "ANU", "Anulado" },
                    { "ATE", "Atendido" },
                    { "EAT", "En atención" },
                    { "PEN", "Pendiente" }
                });

            migrationBuilder.InsertData(
                table: "attentiontype",
                columns: new[] { "attentiontypeid", "description", "isdeleted" },
                values: new object[,]
                {
                    { "AC", "Atención al cliente", false },
                    { "CA", "Cancelación de contrato", false },
                    { "CC", "Cambio de servicio", false },
                    { "CF", "Cambio de forma de pago", false },
                    { "CS", "Contratación de servicio", false },
                    { "PS", "Pago de servicio", false }
                });

            migrationBuilder.InsertData(
                table: "menu",
                columns: new[] { "menuid", "active", "icon", "menuorder", "route", "title" },
                values: new object[,]
                {
                    { 1, true, "bi-house-door", 1, "/home", "Inicio" },
                    { 2, true, "bi-speedometer2", 2, "/dashboard", "Dashboard" },
                    { 3, true, "bi-people", 3, "/admin/users", "Usuarios" },
                    { 4, true, "bi-safe", 4, "/admin/cashes", "Cajas" },
                    { 5, true, "bi-router", 5, "/admin/services", "Servicios" },
                    { 6, true, "bi-journal-text", 6, "/admin/catalogs", "Catálogos" },
                    { 7, true, "bi-person-badge", 7, "/manager/cashes", "Asignación de cajas" },
                    { 8, true, "bi-ticket-perforated", 8, "/manager/turns", "Turnos" },
                    { 9, true, "bi-person-plus", 9, "/manager/users", "Usuarios" },
                    { 10, true, "bi-cash-coin", 10, "/cashier/cash", "Procesos de caja" },
                    { 11, true, "bi-person-vcard", 11, "/cashier/clients", "Clientes" }
                });

            migrationBuilder.InsertData(
                table: "methodpayment",
                columns: new[] { "methodpaymentid", "description", "isdeleted" },
                values: new object[,]
                {
                    { 1, "Efectivo", false },
                    { 2, "Tarjeta de crédito", false },
                    { 3, "Tarjeta de débito", false },
                    { 4, "Transferencia bancaria", false }
                });

            migrationBuilder.InsertData(
                table: "rol",
                columns: new[] { "rolid", "rolname" },
                values: new object[,]
                {
                    { 1, "ADMINISTRADOR" },
                    { 2, "GESTOR" },
                    { 3, "CAJERO" }
                });

            migrationBuilder.InsertData(
                table: "statuscontract",
                columns: new[] { "statusid", "description" },
                values: new object[,]
                {
                    { "CAN", "Contrato cancelado" },
                    { "REN", "Renovación de servicio" },
                    { "SUS", "Contrato sustituido" },
                    { "VIG", "Contrato vigente" }
                });

            migrationBuilder.InsertData(
                table: "userstatus",
                columns: new[] { "statusid", "description" },
                values: new object[,]
                {
                    { "ACT", "Activo" },
                    { "BLO", "Bloqueado" },
                    { "INA", "Inactivo" },
                    { "PEN", "Pendiente de aprobación" }
                });

            migrationBuilder.InsertData(
                table: "rolmenu",
                columns: new[] { "menu_menuid", "rol_rolid" },
                values: new object[,]
                {
                    { 1, 1 },
                    { 2, 1 },
                    { 3, 1 },
                    { 4, 1 },
                    { 5, 1 },
                    { 6, 1 },
                    { 1, 2 },
                    { 7, 2 },
                    { 8, 2 },
                    { 9, 2 },
                    { 1, 3 },
                    { 10, 3 },
                    { 11, 3 }
                });

            migrationBuilder.CreateIndex(
                name: "IX_attention_attentionstatus_statusid",
                table: "attention",
                column: "attentionstatus_statusid");

            migrationBuilder.CreateIndex(
                name: "IX_attention_attentiontype_attentiontypeid",
                table: "attention",
                column: "attentiontype_attentiontypeid");

            migrationBuilder.CreateIndex(
                name: "IX_attention_client_clientid",
                table: "attention",
                column: "client_clientid");

            migrationBuilder.CreateIndex(
                name: "IX_attention_turn_turnid",
                table: "attention",
                column: "turn_turnid");

            migrationBuilder.CreateIndex(
                name: "IX_attention_usercashierid",
                table: "attention",
                column: "usercashierid");

            migrationBuilder.CreateIndex(
                name: "UX_cashsession_open_cash",
                table: "cashsession",
                column: "cash_cashid",
                unique: true,
                filter: "[enddate] IS NULL");

            migrationBuilder.CreateIndex(
                name: "UX_cashsession_open_user",
                table: "cashsession",
                column: "user_userid",
                unique: true,
                filter: "[enddate] IS NULL");

            migrationBuilder.CreateIndex(
                name: "IX_client_identification",
                table: "client",
                column: "identification",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_contract_client_clientid",
                table: "contract",
                column: "client_clientid");

            migrationBuilder.CreateIndex(
                name: "IX_contract_methodpayment_methodpaymentid",
                table: "contract",
                column: "methodpayment_methodpaymentid");

            migrationBuilder.CreateIndex(
                name: "IX_contract_previouscontractid",
                table: "contract",
                column: "previouscontractid");

            migrationBuilder.CreateIndex(
                name: "IX_contract_service_serviceid",
                table: "contract",
                column: "service_serviceid");

            migrationBuilder.CreateIndex(
                name: "IX_contract_statuscontract_statusid",
                table: "contract",
                column: "statuscontract_statusid");

            migrationBuilder.CreateIndex(
                name: "IX_contract_usercreate",
                table: "contract",
                column: "usercreate");

            migrationBuilder.CreateIndex(
                name: "IX_device_service_serviceid",
                table: "device",
                column: "service_serviceid");

            migrationBuilder.CreateIndex(
                name: "IX_passwordreset_tokenhash",
                table: "passwordreset",
                column: "tokenhash",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_passwordreset_user_userid",
                table: "passwordreset",
                column: "user_userid");

            migrationBuilder.CreateIndex(
                name: "IX_payments_client_clientid",
                table: "payments",
                column: "client_clientid");

            migrationBuilder.CreateIndex(
                name: "IX_payments_contract_contractid",
                table: "payments",
                column: "contract_contractid");

            migrationBuilder.CreateIndex(
                name: "IX_payments_methodpayment_methodpaymentid",
                table: "payments",
                column: "methodpayment_methodpaymentid");

            migrationBuilder.CreateIndex(
                name: "IX_payments_usercashierid",
                table: "payments",
                column: "usercashierid");

            migrationBuilder.CreateIndex(
                name: "IX_rol_rolname",
                table: "rol",
                column: "rolname",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_rolmenu_menu_menuid",
                table: "rolmenu",
                column: "menu_menuid");

            migrationBuilder.CreateIndex(
                name: "IX_service_servicename",
                table: "service",
                column: "servicename",
                unique: true,
                filter: "[isdeleted] = 0");

            migrationBuilder.CreateIndex(
                name: "IX_turn_attentionstatus_statusid",
                table: "turn",
                column: "attentionstatus_statusid");

            migrationBuilder.CreateIndex(
                name: "IX_turn_attentiontype_attentiontypeid",
                table: "turn",
                column: "attentiontype_attentiontypeid");

            migrationBuilder.CreateIndex(
                name: "IX_turn_cash_cashid_turndate_attentionstatus_statusid",
                table: "turn",
                columns: new[] { "cash_cashid", "turndate", "attentionstatus_statusid" });

            migrationBuilder.CreateIndex(
                name: "IX_turn_description_turndate",
                table: "turn",
                columns: new[] { "description", "turndate" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_turn_turndate_attentiontype_attentiontypeid",
                table: "turn",
                columns: new[] { "turndate", "attentiontype_attentiontypeid" });

            migrationBuilder.CreateIndex(
                name: "IX_turn_usercashierid",
                table: "turn",
                column: "usercashierid");

            migrationBuilder.CreateIndex(
                name: "IX_turn_usergestorid",
                table: "turn",
                column: "usergestorid");

            migrationBuilder.CreateIndex(
                name: "IX_user_email",
                table: "user",
                column: "email",
                unique: true,
                filter: "[isdeleted] = 0");

            migrationBuilder.CreateIndex(
                name: "IX_user_rol_rolid",
                table: "user",
                column: "rol_rolid");

            migrationBuilder.CreateIndex(
                name: "IX_user_userapproval",
                table: "user",
                column: "userapproval");

            migrationBuilder.CreateIndex(
                name: "IX_user_usercreate",
                table: "user",
                column: "usercreate");

            migrationBuilder.CreateIndex(
                name: "IX_user_username",
                table: "user",
                column: "username",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_user_userstatus_statusid",
                table: "user",
                column: "userstatus_statusid");

            migrationBuilder.CreateIndex(
                name: "IX_usercash_assignedby",
                table: "usercash",
                column: "assignedby");

            migrationBuilder.CreateIndex(
                name: "IX_usercash_cash_cashid",
                table: "usercash",
                column: "cash_cashid");

            migrationBuilder.CreateIndex(
                name: "IX_usersession_user_userid_active",
                table: "usersession",
                columns: new[] { "user_userid", "active" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "attention");

            migrationBuilder.DropTable(
                name: "cashsession");

            migrationBuilder.DropTable(
                name: "device");

            migrationBuilder.DropTable(
                name: "passwordreset");

            migrationBuilder.DropTable(
                name: "payments");

            migrationBuilder.DropTable(
                name: "rolmenu");

            migrationBuilder.DropTable(
                name: "usercash");

            migrationBuilder.DropTable(
                name: "usersession");

            migrationBuilder.DropTable(
                name: "turn");

            migrationBuilder.DropTable(
                name: "contract");

            migrationBuilder.DropTable(
                name: "menu");

            migrationBuilder.DropTable(
                name: "attentionstatus");

            migrationBuilder.DropTable(
                name: "attentiontype");

            migrationBuilder.DropTable(
                name: "cash");

            migrationBuilder.DropTable(
                name: "client");

            migrationBuilder.DropTable(
                name: "methodpayment");

            migrationBuilder.DropTable(
                name: "service");

            migrationBuilder.DropTable(
                name: "statuscontract");

            migrationBuilder.DropTable(
                name: "user");

            migrationBuilder.DropTable(
                name: "rol");

            migrationBuilder.DropTable(
                name: "userstatus");
        }
    }
}
